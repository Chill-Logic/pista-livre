import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LeadSignal } from "./lead-signal.entity";
import type { CreatePublicBlockInput, PublicBlock, PublicBlockRepository } from "./public-block.entity";
import { blockKeysOf, PublicBlockService } from "./public-block.service";

const signal = (leadId: string, ip: string | null, visitorId: string | null, deviceHash: string | null = "same-iphone") =>
  ({ leadId, ip, visitorId, deviceHash }) as LeadSignal;

function memoryRepo() {
  const rows: PublicBlock[] = [];
  const repo: PublicBlockRepository = {
    findActive: async (keys, now) =>
      rows.filter(
        (b) => !b.revokedAt && (!b.expiresAt || b.expiresAt > now) && keys.some((k) => k.kind === b.kind && k.value === b.value),
      ),
    listActive: async () => rows.filter((b) => !b.revokedAt),
    create: async (input: CreatePublicBlockInput) => {
      const b = { ...input, id: `b${rows.length + 1}`, revokedAt: null, createdAt: new Date() } as PublicBlock;
      rows.push(b);
      return b;
    },
    revoke: async (ids, _u, at) => {
      let n = 0;
      for (const b of rows) if (ids.includes(b.id) && !b.revokedAt) { b.revokedAt = at; n++; }
      return n;
    },
  };
  return { rows, repo };
}

describe("bloqueio dos formulários públicos", () => {
  it("bloqueia IP e navegador, nunca a impressão digital do aparelho", () => {
    const keys = blockKeysOf([signal("l1", "147.90.89.226", "v1"), signal("l1", "147.90.89.226", "v1")]);
    assert.deepEqual(keys, [
      { kind: "IP", value: "147.90.89.226" },
      { kind: "VISITOR", value: "v1" },
    ]);
  });

  it("bloquear de novo não duplica; IP vence em 90 dias e navegador não", async () => {
    const { rows, repo } = memoryRepo();
    const service = new PublicBlockService(repo, async () => [signal("l1", "1.1.1.1", "v1")]);
    const now = new Date("2026-12-22T12:00:00Z");
    await service.blockLeads(["l1"], { sourceLeadId: "l1", reason: null, userId: "u" }, now);
    await service.blockLeads(["l1"], { sourceLeadId: "l1", reason: null, userId: "u" }, now);
    assert.equal(rows.length, 2);
    const ip = rows.find((b) => b.kind === "IP")!;
    assert.equal(ip.expiresAt?.toISOString(), "2027-03-22T12:00:00.000Z");
    assert.equal(rows.find((b) => b.kind === "VISITOR")!.expiresAt, null);
  });

  it("confere o visitante e desbloqueia", async () => {
    const { repo } = memoryRepo();
    const service = new PublicBlockService(repo, async () => [signal("l1", "1.1.1.1", "v1")]);
    const created = await service.blockLeads(["l1"], { sourceLeadId: "l1", reason: "ataque", userId: "u" });
    assert.equal(await service.isBlocked({ ip: "1.1.1.1", visitorId: null }), true);
    assert.equal(await service.isBlocked({ ip: "9.9.9.9", visitorId: "v1" }), true);
    assert.equal(await service.isBlocked({ ip: "9.9.9.9", visitorId: "outro" }), false);
    await service.revoke(created.map((b) => b.id), "u");
    assert.equal(await service.isBlocked({ ip: "1.1.1.1", visitorId: "v1" }), false);
  });

  it("falha do banco nunca barra um lead de verdade", async () => {
    const { repo } = memoryRepo();
    repo.findActive = async () => { throw new Error("db fora"); };
    const service = new PublicBlockService(repo, async () => []);
    assert.equal(await service.isBlocked({ ip: "1.1.1.1", visitorId: null }), false);
  });
});
