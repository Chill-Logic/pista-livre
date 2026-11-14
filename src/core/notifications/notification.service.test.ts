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
    create: async (input) => {
      if (input.dedupKey && notifications.some((n) => n.userId === input.userId && n.dedupKey === input.dedupKey)) {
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
