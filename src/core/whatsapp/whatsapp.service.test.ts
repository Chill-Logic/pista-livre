import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WhatsAppBot, WhatsAppBotPatch, WhatsAppBridgePort } from "./whatsapp-bridge.port";
import { SERVICE_APP_NAME, WhatsAppService, type WhatsAppConfig } from "./whatsapp.service";

function setup(initial: Partial<WhatsAppConfig> | null = {}) {
  let cfg: WhatsAppConfig | null =
    initial === null ? null : { bridgeUrl: "http://bridge", botKey: "wbk_x", backendUrl: "", serviceClientId: "", ...initial };
  const patches: WhatsAppBotPatch[] = [];
  const bridgeCalls: unknown[][] = [];
  let bot: WhatsAppBot = {
    name: "Livrinho", connector: "locari-chat", backendUrl: null, hasBackendToken: false,
    allowedGroupIds: [], triggers: ["livrinho,"], active: true, directMessages: true, number: null, state: "none",
  };
  const bridge: WhatsAppBridgePort = {
    getBot: async () => bot,
    updateBot: async (patch) => {
      patches.push(patch);
      bot = {
        ...bot,
        ...(patch.backendUrl !== undefined && { backendUrl: patch.backendUrl }),
        ...(patch.backendToken !== undefined && { hasBackendToken: true }),
        ...(patch.allowedGroupIds !== undefined && { allowedGroupIds: patch.allowedGroupIds }),
        ...(patch.triggers !== undefined && { triggers: patch.triggers }),
      };
      return bot;
    },
    qr: async () => ({ connected: false, phone: null, qr: "data:" }),
    groups: async () => [],
    newNumber: async () => bot,
    logout: async () => {},
    sendMessage: async () => {},
    memberGroups: async (phone) => (phone === "5521993710218" ? [{ id: "1@g.us", subject: "Movimentações" }, { id: "2@g.us", subject: "Livreto" }] : []),
    sendDirect: async () => ({ messageId: null }),
    sendDirectMedia: async () => ({ messageId: null }),
    presence: async (phone, chatId, state) => {
      bridgeCalls.push(["presence", phone, chatId, state]);
    },
    markRead: async (phone, chatId, ids) => {
      bridgeCalls.push(["markRead", phone, chatId, ids]);
    },
    groupMessages: async (chatId, phone, opts) => ({
      id: chatId,
      subject: chatId === "1@g.us" ? "Movimentações" : "Livreto",
      messages: [{ author: opts.author ?? "Leonardo", text: "(áudio) oi", sentAt: "2026-11-21T15:50:00Z" }],
    }),
  };
  const created: string[] = [];
  const rotated: string[] = [];
  let existing = new Set<string>();
  const oauth = {
    createServiceClient: async (name: string) => {
      created.push(name);
      const id = `client-${created.length}`;
      existing.add(id);
      return { client: { id } as never, token: `pls_new_${created.length}` };
    },
    rotateServiceSecret: async (id: string) => {
      if (!existing.has(id)) throw Object.assign(new Error("gone"), { code: "NOT_FOUND" });
      rotated.push(id);
      return `pls_rot_${rotated.length}`;
    },
  };
  const store = {
    get: async () => cfg,
    setServiceClientId: async (id: string) => {
      if (cfg) cfg = { ...cfg, serviceClientId: id };
    },
  };
  const service = new WhatsAppService(bridge, store, oauth, "http://app/");
  return {
    service, patches, created, rotated, bridgeCalls,
    cfg: () => cfg,
    forget: () => { existing = new Set(); },
  };
}

describe("WhatsAppService", () => {
  it("sem integração preenchida: não configurado", async () => {
    const { service } = setup(null);
    assert.deepEqual(await service.status(), { configured: false, linked: false, bot: null });
    await assert.rejects(service.connect(), /integração do WhatsApp/);
  });

  it("digitando e lido: telefone só com dígitos; lista vazia nem chama a ponte", async () => {
    const { service, bridgeCalls } = setup();
    await service.presence("(21) 90000-0777", "1@lid", "typing");
    await service.markRead("21 90000-0777", null, []);
    await service.markRead("21 90000-0777", null, ["A"]);
    assert.deepEqual(bridgeCalls, [
      ["presence", "21900000777", "1@lid", "typing"],
      ["markRead", "21900000777", null, ["A"]],
    ]);
  });

  it("a 1ª conexão cria o app de serviço e entrega o token à ponte", async () => {
    const t = setup();
    const status = await t.service.connect();
    assert.deepEqual(t.created, [SERVICE_APP_NAME]);
    assert.equal(t.cfg()?.serviceClientId, "client-1");
    assert.deepEqual(t.patches[0], { backendUrl: "http://app", backendToken: "pls_new_1" });
    assert.equal(status.linked, true);
  });

  it("reconectar troca o token do MESMO app", async () => {
    const t = setup();
    await t.service.connect();
    await t.service.connect();
    assert.equal(t.created.length, 1);
    assert.deepEqual(t.rotated, ["client-1"]);
    assert.equal(t.patches[1].backendToken, "pls_rot_1");
  });

  it("app removido: cria outro", async () => {
    const t = setup();
    await t.service.connect();
    t.forget();
    await t.service.connect();
    assert.equal(t.created.length, 2);
    assert.equal(t.cfg()?.serviceClientId, "client-2");
  });

  it("usa o endereço da integração quando preenchido", async () => {
    const t = setup({ backendUrl: "http://pista-livre.railway.internal:3000/" });
    await t.service.connect();
    assert.equal(t.patches[0].backendUrl, "http://pista-livre.railway.internal:3000");
  });

  it("grupos e gatilhos: valida e limpa", async () => {
    const t = setup();
    await assert.rejects(t.service.updateSettings({ allowedGroupIds: ["123"] }), /Grupos inválidos/);
    await assert.rejects(t.service.updateSettings({ triggers: ["x".repeat(41)] }), /até 40/);
    const bot = await t.service.updateSettings({
      allowedGroupIds: ["1@g.us", "1@g.us"],
      triggers: [" livrinho, ", "livrinho,", "", "livro"],
    });
    assert.deepEqual(bot.allowedGroupIds, ["1@g.us"]);
    assert.deepEqual(bot.triggers, ["livrinho,", "livro"]);
  });

  it("conversa do grupo: lê os grupos da pessoa, filtra pelo nome e passa o autor", async () => {
    const t = setup();
    const all = await t.service.conversation("5521993710218", {});
    assert.deepEqual(all.read.map((g) => g.subject), ["Movimentações", "Livreto"]);
    const one = await t.service.conversation("5521993710218", { group: "movimentacoes", author: "Leo", limit: 10 });
    assert.deepEqual(one.read.map((g) => g.id), ["1@g.us"]);
    assert.equal(one.read[0].messages[0].author, "Leo");
    const outsider = await t.service.conversation("5521911112222", {});
    assert.deepEqual(outsider, { groups: [], read: [] });
  });
});
