import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ReimbursementRequest } from "./reimbursement.entity";
import type { ReimbursementRepository, UpdateReimbursementData } from "./reimbursement.repository";
import { ReimbursementService } from "./reimbursement.service";

function request(over: Partial<ReimbursementRequest> = {}): ReimbursementRequest {
  return {
    id: "r1", customerId: "c1", rentalId: "l1", maintenanceId: null, walletMethodId: "w1", pixOwnerName: "Rafael", mileage: null,
    amount: 52, reason: "Troca de óleo", pixKey: "x", pixKeyType: "CPF", status: "PENDING", staffNote: null,
    reviewedByUserId: null, reviewedAt: null, transferId: null, approvedAt: null, approvedByUserId: null,
    notMaintenanceReason: null, paidAt: null, paidAmount: null, paidNote: null, notifiedAt: null, createdAt: new Date(), ...over,
  };
}

function setup(rows: ReimbursementRequest[]) {
  const db = new Map(rows.map((r) => [r.id, r]));
  const events: string[] = [];
  const repo = {
    findById: async (id: string) => db.get(id) ?? null,
    findActiveByMaintenanceId: async (mid: string) =>
      [...db.values()].find((r) => r.maintenanceId === mid && r.status !== "REJECTED") ?? null,
    update: async (id: string, data: UpdateReimbursementData) => {
      const next = { ...db.get(id)!, ...data } as ReimbursementRequest;
      db.set(id, next);
      return next;
    },
  } as unknown as ReimbursementRepository;
  const service = new ReimbursementService(repo, {} as never, { publish: (e: { type: string }) => events.push(e.type) } as never);
  return { service, db, events };
}

describe("reembolso: aprovar com vínculo, depois marcar como pago", () => {
  it("aprova ligado à manutenção, sem mover dinheiro, e vai para aguardando pagamento", async () => {
    const { service, events } = setup([request()]);
    const r = await service.approve("r1", "u1", { maintenanceId: "m1" });
    assert.equal(r.status, "APPROVED");
    assert.equal(r.maintenanceId, "m1");
    assert.equal(r.transferId, null);
    assert.equal(r.approvedByUserId, "u1");
    assert.deepEqual(events, ["reimbursement.updated"]);
  });

  it("'não é manutenção' exige o motivo", async () => {
    const { service } = setup([request()]);
    await assert.rejects(service.approve("r1", "u1", { notMaintenanceReason: " " }));
    const r = await service.approve("r1", "u1", { notMaintenanceReason: "Taxa do pátio" });
    assert.equal(r.notMaintenanceReason, "Taxa do pátio");
    assert.equal(r.maintenanceId, null);
  });

  it("a manutenção não pode estar em outro pedido vivo", async () => {
    const { service } = setup([request(), request({ id: "r2", maintenanceId: "m1", status: "PAID" })]);
    await assert.rejects(service.approve("r1", "u1", { maintenanceId: "m1" }), /outro pedido/);
  });

  it("não marca como pago antes de aprovar; depois marca", async () => {
    const { service } = setup([request()]);
    await assert.rejects(
      service.markPaid("r1", "u1", { paidAt: new Date("2026-11-24"), paidAmount: 52 }),
      /Aprove o reembolso antes/,
    );
    await service.approve("r1", "u1", { maintenanceId: "m1" });
    const paid = await service.markPaid("r1", "u1", { paidAt: new Date("2026-11-24"), paidAmount: 52 });
    assert.equal(paid.status, "PAID");
  });

  it("recusa em análise ou aprovado não pago; não recusa pago nem aprova duas vezes", async () => {
    const { service } = setup([request(), request({ id: "r2", status: "PAID" })]);
    await service.approve("r1", "u1", { maintenanceId: "m1" });
    await assert.rejects(service.approve("r1", "u1", { maintenanceId: "m1" }), /já foi aprovado/);
    const rejected = await service.reject("r1", "u1", "Valor não confere");
    assert.equal(rejected.status, "REJECTED");
    await assert.rejects(service.reject("r2", "u1", "Valor não confere"));
  });

  it("aprovado legado (transferência em andamento) não é marcado como pago à mão", async () => {
    const { service } = setup([request({ status: "APPROVED", transferId: "t1" })]);
    await assert.rejects(service.markPaid("r1", "u1", { paidAt: new Date("2026-11-24"), paidAmount: 52 }));
  });
});

describe("reembolso: aprovar já pago (uma escrita só)", () => {
  it("aprova e marca como pago na mesma gravação, com um aviso só", async () => {
    const { service, events, db } = setup([request()]);
    const r = await service.approve("r1", "u1", { maintenanceId: "m1" }, { paidAt: new Date("2026-12-09"), paidAmount: 52, note: " pix " });
    assert.equal(r.status, "PAID");
    assert.equal(r.maintenanceId, "m1");
    assert.equal(r.approvedByUserId, "u1");
    assert.equal(r.paidAmount, 52);
    assert.equal(r.paidNote, "pix");
    assert.equal(db.get("r1")?.status, "PAID");
    assert.deepEqual(events, ["reimbursement.updated"]);
  });

  it("valor de pagamento inválido não aprova nada", async () => {
    const { service, db } = setup([request()]);
    await assert.rejects(
      service.approve("r1", "u1", { maintenanceId: "m1" }, { paidAt: new Date("2026-12-09"), paidAmount: 0 }),
      (e: { details?: Record<string, string> }) => Boolean(e.details?.paidAmount),
    );
    assert.equal(db.get("r1")?.status, "PENDING");
  });
});

describe("reembolso: aviso só com o envio concluído", () => {
  function withSubmit(rows: ReimbursementRequest[], staleIds: string[] = []) {
    const { service, events } = setup(rows);
    const sent = new Set<string>();
    const repo = (service as unknown as { repo: Record<string, unknown> }).repo;
    repo.claimSubmitted = async (id: string) => (sent.has(id) ? false : (sent.add(id), true));
    repo.unsubmittedBefore = async () => staleIds.filter((id) => !sent.has(id));
    return { service, events };
  }

  it("criar não avisa; o envio concluído avisa uma vez só", async () => {
    const { service, events } = withSubmit([request()]);
    assert.equal(await service.submit("r1"), true);
    assert.equal(await service.submit("r1"), false);
    assert.deepEqual(events, ["reimbursement.submitted"]);
  });

  it("sem envio concluído, o job avisa depois", async () => {
    const { service, events } = withSubmit([request(), request({ id: "r2" })], ["r1", "r2"]);
    await service.submit("r1");
    assert.equal(await service.submitStale(new Date()), 1);
    assert.deepEqual(events, ["reimbursement.submitted", "reimbursement.submitted"]);
  });
});
