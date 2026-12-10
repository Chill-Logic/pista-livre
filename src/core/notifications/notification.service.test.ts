import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  NotificationPreference,
  NotificationRecord,
  PushMessage,
  PushSubscriptionRecord,
} from "./notification.entity";
import type { NotificationRepository } from "./notification.repository";
import { NotificationService } from "./notification.service";

/** In-memory repository: enough to check who gets what. */
function memoryRepo() {
  const notifications: (NotificationRecord & { dedupKey: string | null })[] = [];
  const roles = new Map<string, Map<string, boolean>>();
  const prefs = new Map<string, Map<string, NotificationPreference>>();
  const subs: PushSubscriptionRecord[] = [];
  const repo: NotificationRepository = {
    staff: async () => [
      { id: "ana", name: "Ana", role: "ADMIN" },
      { id: "beto", name: "Beto", role: "AGENT" },
    ],
    roleSettings: async () => roles,
    setRoleSettings: async (role, allowed) => {
      roles.set(role, new Map(Object.entries(allowed)));
    },
    userSettings: async (userId) => prefs.get(userId) ?? new Map(),
    settingsForType: async (type) => {
      const out = new Map<string, NotificationPreference>();
      for (const [userId, byType] of prefs) {
        const p = byType.get(type);
        if (p) out.set(userId, p);
      }
      return out;
    },
    setUserSettings: async (userId, settings) => {
      const byType = prefs.get(userId) ?? new Map();
      for (const [type, value] of Object.entries(settings)) byType.set(type, value);
      prefs.set(userId, byType);
    },
    create: async ({ dedupAliases = [], ...input }) => {
      const keys = [input.dedupKey, ...dedupAliases].filter(Boolean);
      if (keys.length && notifications.some((n) => n.userId === input.userId && keys.includes(n.dedupKey))) {
        return null;
      }
      const record = { ...input, id: `n${notifications.length + 1}`, readAt: null, createdAt: new Date() };
      notifications.push(record);
      return record;
    },
    list: async (userId) => notifications.filter((n) => n.userId === userId),
    unreadCount: async (userId) => notifications.filter((n) => n.userId === userId && !n.readAt).length,
    markRead: async () => undefined,
    subscriptions: async (userId) => subs.filter((s) => s.userId === userId),
    saveSubscription: async (userId, input) => {
      subs.push({ id: `s${subs.length + 1}`, userId, ...input });
    },
    removeSubscription: async () => undefined,
    touchSubscription: async () => undefined,
    digestHour: async () => 8,
    setDigestHour: async () => undefined,
    claimDigest: async () => true,
  };
  return { repo, notifications };
}

function setup() {
  const { repo, notifications } = memoryRepo();
  const pushed: { endpoint: string; message: PushMessage }[] = [];
  const live: string[] = [];
  const service = new NotificationService(
    repo,
    {
      publicKey: "key",
      send: async (subscription, message) => {
        pushed.push({ endpoint: subscription.endpoint, message });
        return "ok";
      },
    },
    (userId) => live.push(userId),
  );
  return { service, repo, notifications, pushed, live };
}

const LEAD = { type: "lead.created", title: "Lead novo", url: "/gestao/crm/1", dedupKey: "lead:1" };

describe("notificações", () => {
  it("todo mundo recebe por padrão, no sininho e ao vivo", async () => {
    const { service, notifications, live } = setup();
    assert.equal(await service.notify(LEAD), 2);
    assert.deepEqual(notifications.map((n) => n.userId).sort(), ["ana", "beto"]);
    assert.deepEqual(live.sort(), ["ana", "beto"]);
  });

  it("a mesma coisa não avisa duas vezes a mesma pessoa", async () => {
    const { service, notifications } = setup();
    await service.notify(LEAD);
    assert.equal(await service.notify(LEAD), 0);
    assert.equal(notifications.length, 2);
  });

  it("o admin tira o aviso do grupo: ninguém do grupo recebe, nem querendo", async () => {
    const { service, notifications } = setup();
    await service.setRoleTypes("AGENT", ["reimbursement.requested"]);
    await service.setMySettings("beto", { "lead.created": { enabled: true } });
    await service.notify(LEAD);
    assert.deepEqual(notifications.map((n) => n.userId), ["ana"]);
  });

  it("a pessoa desliga o aviso: só ela deixa de receber", async () => {
    const { service, notifications } = setup();
    await service.setMySettings("ana", { "lead.created": { enabled: false } });
    await service.notify(LEAD);
    assert.deepEqual(notifications.map((n) => n.userId), ["beto"]);
  });

  it("tudo que tem push tem sininho: sem push, o aviso fica no sininho", async () => {
    const { service, repo, notifications, pushed } = setup();
    await repo.saveSubscription("ana", { endpoint: "https://push/ana", p256dh: "p", auth: "a" });
    await repo.saveSubscription("beto", { endpoint: "https://push/beto", p256dh: "p", auth: "a" });
    await service.setMySettings("beto", { "lead.created": { push: false } });
    await service.notify(LEAD);
    assert.equal(notifications.length, 2);
    assert.deepEqual(pushed.map((p) => p.endpoint), ["https://push/ana"]);
    assert.equal(pushed[0].message.url, "/gestao/crm/1");
  });

  it("tipo desconhecido é recusado", async () => {
    const { service } = setup();
    await assert.rejects(() => service.notify({ type: "x.y", title: "?" }));
  });

  it("a tela da pessoa mostra o bloqueio do grupo e as escolhas dela", async () => {
    const { service } = setup();
    await service.setRoleTypes("AGENT", ["lead.created"]);
    await service.setMySettings("beto", { "lead.created": { push: false } });
    const mine = await service.mySettings("beto", "AGENT");
    const lead = mine.types.find((t) => t.type === "lead.created")!;
    const pix = mine.types.find((t) => t.type === "reconciliation.suggestion")!;
    assert.deepEqual([lead.allowed, lead.enabled, lead.push], [true, true, false]);
    assert.equal(pix.allowed, false);
  });
});

/** The group store in memory: claimed keys and what each notice went through. */
function memoryGroupStore(initial: import("./group-notices").GroupNoticeSettings) {
  let saved = initial;
  const rows = new Map<string, { status: string; draft?: import("./group-notices").GroupNoticeDraft; attempts: number; error: string | null }>();
  const store: import("./group-notices").GroupNoticeStore = {
    groupSettings: async () => saved,
    saveGroupSettings: async (s) => {
      saved = s;
    },
    claimGroupNotice: async (key) => (rows.has(key) ? false : (rows.set(key, { status: "SENT", attempts: 0, error: null }), true)),
    startGroupNotice: async (draft) => {
      if ((draft.aliasKeys ?? []).some((k) => rows.has(k))) return false;
      const row = rows.get(draft.key);
      if (row && row.status !== "FAILED") return false;
      rows.set(draft.key, { status: "SENDING", draft, attempts: row?.attempts ?? 0, error: row?.error ?? null });
      return true;
    },
    finishGroupNotice: async (key, result, attempts) => {
      const row = rows.get(key)!;
      row.attempts += attempts;
      row.status = result.ok ? "SENT" : "FAILED";
      row.error = result.ok ? null : result.error;
    },
    failedGroupNotices: async () =>
      [...rows.values()]
        .filter((r) => r.status === "FAILED" && r.draft)
        .map((r) => ({ ...r.draft!, attempts: r.attempts, lastError: r.error, failedAt: new Date() })),
    failedGroupNotice: async (key) => {
      const r = rows.get(key);
      return r?.status === "FAILED" && r.draft ? { ...r.draft, attempts: r.attempts, lastError: r.error, failedAt: new Date() } : null;
    },
    closeStuckGroupNotices: async (_before, reason) => {
      let n = 0;
      for (const r of rows.values()) {
        if (r.status === "SENDING") {
          r.status = "FAILED";
          r.error = reason;
          n++;
        }
      }
      return n;
    },
  };
  return { store, rows };
}

describe("avisos no grupo do WhatsApp", () => {
  function withGroup(settings: Partial<import("./group-notices").GroupNoticeSettings> = {}) {
    const { repo } = memoryRepo();
    const sent: [string, string][] = [];
    const group = memoryGroupStore({
      groupId: "123@g.us",
      types: ["payment.received"],
      dueSoonMonthlyDays: 3,
      dueSoonWeeklyDays: 1,
      dueSoonMonthlyEvery: null,
      dueSoonWeeklyEvery: null,
      ...settings,
    });
    const service = new NotificationService(repo, null, () => undefined, {
      store: group.store,
      send: async (chatId, text) => void sent.push([chatId, text]),
      appUrl: "https://app.gestao.exemplo",
      retryDelaysMs: [0, 0],
    });
    return { service, sent };
  }

  it("tipo escolhido vai ao grupo uma vez, com título, texto e link", async () => {
    const t = withGroup();
    const input = { type: "payment.received", title: "Pagamento recebido", body: "Rafael: R$ 1.600,00", url: "/gestao/financeiro", dedupKey: "paid:p1" };
    await t.service.notify(input);
    await t.service.notify(input);
    assert.deepEqual(t.sent, [["123@g.us", "🔔 *Pagamento recebido*\nRafael: R$ 1.600,00\nhttps://app.gestao.exemplo/gestao/financeiro"]]);
  });

  it("tipo não escolhido ou sem grupo não vai", async () => {
    const a = withGroup();
    await a.service.notify({ type: "lead.created", title: "Lead novo" });
    assert.equal(a.sent.length, 0);
    const b = withGroup({ groupId: null, types: ["lead.created"] });
    await b.service.notify({ type: "lead.created", title: "Lead novo" });
    assert.equal(b.sent.length, 0);
  });

  it("salvar valida tipos, grupo e dias", async () => {
    const t = withGroup();
    await assert.rejects(t.service.saveGroupSettings({ groupId: "123", types: [] }), /Grupo inválido/);
    await assert.rejects(t.service.saveGroupSettings({ groupId: "1@g.us", types: ["nada"] }), /desconhecido/);
    await assert.rejects(t.service.saveGroupSettings({ groupId: "1@g.us", types: [], dueSoonMonthlyDays: 40 }), /Entre 1 e 30/);
    const ok = await t.service.saveGroupSettings({ groupId: "1@g.us", types: ["payment.due_soon"], dueSoonMonthlyDays: "5" });
    assert.deepEqual(ok, {
      groupId: "1@g.us",
      types: ["payment.due_soon"],
      dueSoonMonthlyDays: 5,
      dueSoonWeeklyDays: 1,
      dueSoonMonthlyEvery: null,
      dueSoonWeeklyEvery: null,
    });
    const rep = await t.service.saveGroupSettings({ groupId: "1@g.us", types: [], dueSoonMonthlyDays: 10, dueSoonMonthlyEvery: "3" });
    assert.equal(rep.dueSoonMonthlyEvery, 3);
  });

  it("enviar teste exige grupo salvo", async () => {
    const t = withGroup({ groupId: null });
    await assert.rejects(t.service.sendGroupTest(), /Escolha o grupo/);
    const u = withGroup();
    await u.service.sendGroupTest();
    assert.match(u.sent[0][1], /Aviso de teste/);
  });
});

describe("vence em breve: de X dias antes, de Z em Z dias", () => {
  it("10 e 3 avisa com 10, 7, 4 e 1 dia; nunca no dia do vencimento", async () => {
    const { isDueSoonDay } = await import("./group-notices");
    const days = Array.from({ length: 12 }, (_, i) => i).filter((d) => isDueSoonDay(d, 10, 3));
    assert.deepEqual(days, [1, 4, 7, 10]);
  });
  it("sem repetição, só nos X dias", async () => {
    const { isDueSoonDay } = await import("./group-notices");
    assert.deepEqual(Array.from({ length: 12 }, (_, i) => i).filter((d) => isDueSoonDay(d, 3, null)), [3]);
  });
});

describe("primeira rodada de uma fonte nova no grupo", () => {
  it("marca as de hoje como avisadas sem mandar; depois só as novas vão", async () => {
    const { repo } = memoryRepo();
    const sent: string[] = [];
    const service = new NotificationService(repo, null, () => undefined, {
      store: memoryGroupStore({ groupId: "g@g.us", types: ["bank.credit"], dueSoonMonthlyDays: 3, dueSoonWeeklyDays: 1, dueSoonMonthlyEvery: null, dueSoonWeeklyEvery: null }).store,
      send: async (_c, text) => void sent.push(text),
      appUrl: null,
    });
    assert.equal(await service.primeGroupOnce("bank", ["credit:a"]), true);
    assert.equal(await service.primeGroupOnce("bank", ["credit:b"]), false);
    await service.notify({ type: "bank.credit", title: "Transação recebida", body: "A", dedupKey: "credit:a" });
    await service.notify({ type: "bank.credit", title: "Transação recebida", body: "B", dedupKey: "credit:b" });
    assert.deepEqual(sent, ["🔔 *Transação recebida*\nB"]);
  });
});

describe("linha do banco já avisada pela chave antiga", () => {
  it("não avisa de novo no sininho nem no grupo quando ganha a chave nova", async () => {
    const { repo, notifications } = memoryRepo();
    const sent: string[] = [];
    const service = new NotificationService(repo, null, () => undefined, {
      store: memoryGroupStore({ groupId: "g@g.us", types: ["bank.credit"], dueSoonMonthlyDays: 3, dueSoonWeeklyDays: 1, dueSoonMonthlyEvery: null, dueSoonWeeklyEvery: null }).store,
      send: async (_c, text) => void sent.push(text),
      appUrl: null,
    });
    const notice = { type: "bank.credit", title: "Transação recebida", body: "Ruan: pix de R$ 100,00" };
    await service.notify({ ...notice, dedupKey: "credit:2026-12-05|C|10000|PIX|Pix recebido|Ruan#0" });
    const again = await service.notify({
      ...notice,
      dedupKey: "credit:inter:abc",
      dedupAliases: ["credit:2026-12-05|C|10000|PIX|Pix recebido|Ruan#0"],
    });
    assert.equal(again, 0);
    assert.equal(notifications.length, 2); // one per staff member, the first time only
    assert.equal(sent.length, 1);
  });
});

describe("aviso no grupo que falha", () => {
  const providerError = (message: string) => Object.assign(new Error(message), { code: "PROVIDER_ERROR" });
  const pix = { type: "payment.received", title: "Transação enviada", body: "Wilton: pix de R$ 93,80", dedupKey: "debit:w1" };
  const KEY = "g@g.us:debit:w1";
  const TEXT = "🔔 *Transação enviada*\nWilton: pix de R$ 93,80";

  function setup() {
    const { repo } = memoryRepo();
    const sent: string[] = [];
    // Each queued outcome is used once: an Error fails that try; when empty, it goes.
    const outcomes: Error[] = [];
    const group = memoryGroupStore({ groupId: "g@g.us", types: ["payment.received"], dueSoonMonthlyDays: 3, dueSoonWeeklyDays: 1, dueSoonMonthlyEvery: null, dueSoonWeeklyEvery: null });
    const service = new NotificationService(repo, null, () => undefined, {
      store: group.store,
      send: async (_c, text) => {
        const outcome = outcomes.shift();
        if (outcome) throw outcome;
        sent.push(text);
      },
      appUrl: null,
      retryDelaysMs: [0, 0],
    });
    return { service, sent, outcomes, rows: group.rows };
  }

  it("a ponte piscou: tenta de novo na hora e o aviso chega", async () => {
    const t = setup();
    t.outcomes.push(providerError("A ponte do WhatsApp não respondeu."), providerError("A ponte do WhatsApp respondeu 502."));
    await t.service.notify(pix);
    assert.deepEqual(t.sent, [TEXT]);
    assert.equal(t.rows.get(KEY)?.status, "SENT");
    assert.equal(t.rows.get(KEY)?.attempts, 3);
  });

  it("caiu nas três tentativas: fica FAILED com o texto, e o mesmo evento de novo tenta outra vez", async () => {
    const t = setup();
    t.outcomes.push(providerError("fora"), providerError("fora"), providerError("fora"));
    await t.service.notify(pix);
    assert.equal(t.sent.length, 0);
    const [failed] = await t.service.failedGroupNotices();
    assert.equal(failed.key, KEY);
    assert.equal(failed.text, TEXT);
    assert.equal(failed.lastError, "fora");
    await t.service.notify(pix);
    assert.deepEqual(t.sent, [TEXT]);
    assert.deepEqual(await t.service.failedGroupNotices(), []);
  });

  it("chave recusada não adianta repetir: uma tentativa só", async () => {
    const t = setup();
    t.outcomes.push(new Error("A ponte recusou a chave do bot."));
    await t.service.notify(pix);
    assert.equal(t.rows.get(KEY)?.attempts, 1);
    assert.equal(t.rows.get(KEY)?.status, "FAILED");
  });

  it("o admin reenvia o que falhou; reenviar de novo é recusado", async () => {
    const t = setup();
    t.outcomes.push(providerError("fora"), providerError("fora"), providerError("fora"));
    await t.service.notify(pix);
    await t.service.resendGroupNotice(KEY);
    assert.deepEqual(t.sent, [TEXT]);
    await assert.rejects(t.service.resendGroupNotice(KEY), /não está entre os que falharam/);
  });

  it("reenvio que falha de novo diz o motivo e o aviso continua na lista", async () => {
    const t = setup();
    t.outcomes.push(providerError("fora"), providerError("fora"), providerError("fora"));
    await t.service.notify(pix);
    t.outcomes.push(new Error("O bot está sem número na ponte."));
    await assert.rejects(t.service.resendGroupNotice(KEY), /Não foi de novo: O bot está sem número/);
    assert.equal((await t.service.failedGroupNotices()).length, 1);
  });

  it("aviso sem chave de evento que falha também fica para reenviar", async () => {
    const t = setup();
    t.outcomes.push(new Error("A ponte recusou a chave do bot."));
    await t.service.notify({ type: "payment.received", title: "Pagamento recebido" });
    const [failed] = await t.service.failedGroupNotices();
    assert.match(failed.key, /^g@g\.us:once:/);
  });
});

describe("aviso preso em envio", () => {
  it("a varredura fecha como falha (vai para Reenviar), sem reenviar sozinho", async () => {
    const { repo } = memoryRepo();
    const group = memoryGroupStore({
      groupId: "123@g.us",
      types: ["payment.received"],
      dueSoonMonthlyDays: 3,
      dueSoonWeeklyDays: 1,
      dueSoonMonthlyEvery: null,
      dueSoonWeeklyEvery: null,
    });
    const sent: string[] = [];
    const service = new NotificationService(repo, null, () => undefined, {
      store: group.store,
      send: async (_chatId, text) => void sent.push(text),
      appUrl: null,
      retryDelaysMs: [0, 0],
    });
    const draft = { key: "123@g.us:x", chatId: "123@g.us", type: "payment.received", title: "T", text: "texto" };
    await group.store.startGroupNotice(draft); // the process "died" here
    assert.equal(await service.closeStuckGroupNotices(new Date()), 1);
    assert.equal(sent.length, 0);
    const failed = await service.failedGroupNotices();
    assert.equal(failed.length, 1);
    assert.match(failed[0].lastError ?? "", /interrompido/);
  });
});
