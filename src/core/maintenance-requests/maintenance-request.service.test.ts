import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MaintenanceRequest } from "./maintenance-request.entity";
import type {
  CreateMaintenanceRequestData,
  MaintenanceRequestRepository,
  UpdateMaintenanceRequestData,
} from "./maintenance-request.repository";
import { MaintenanceRequestService } from "./maintenance-request.service";

function setup(opts: { running?: { id: string; customerId: string } | null } = {}) {
  const db = new Map<string, MaintenanceRequest>();
  const events: string[] = [];
  let n = 0;
  const repo = {
    create: async (data: CreateMaintenanceRequestData) => {
      const row: MaintenanceRequest = {
        ...data,
        id: `p${++n}`,
        status: "OPEN",
        maintenanceId: null,
        customerDebtId: null,
        resolutionNote: null,
        resolvedByUserId: null,
        resolvedAt: null,
        createdAt: new Date(),
      };
      db.set(row.id, row);
      return row;
    },
    update: async (id: string, data: UpdateMaintenanceRequestData) => {
      const next = { ...db.get(id)!, ...data };
      db.set(id, next);
      return next;
    },
    findById: async (id: string) => db.get(id) ?? null,
    delete: async (id: string) => void db.delete(id),
    activeRentalOf: async () => opts.running ?? null,
    maintenanceVehicle: async (id: string) => (id === "m-outro" ? "v2" : id.startsWith("m") ? "v1" : null),
    debtCustomer: async (id: string) => (id === "d-outro" ? "c2" : id.startsWith("d") ? "c1" : null),
  } as unknown as MaintenanceRequestRepository;
  const service = new MaintenanceRequestService(repo, { publish: (e: { type: string }) => events.push(e.type) } as never);
  return { service, db, events };
}

const base = { vehicleId: "v1", origin: "STAFF" as const, description: "Trocar a relação", mileage: 12_345 };

describe("pedido de manutenção", () => {
  it("exige o que precisa ser feito; o km é opcional, mas não inválido", async () => {
    const { service } = setup();
    assert.equal((await service.create({ ...base, mileage: null })).mileage, null);
    await assert.rejects(service.create({ ...base, mileage: 0 }), /Dados inválidos/);
    await assert.rejects(service.create({ ...base, description: "  " }), /Dados inválidos/);
    await assert.rejects(service.create({ ...base, services: ["XPTO"] }), /Dados inválidos/);
  });

  it("liga sozinho à locação ativa do veículo (= o cliente) e avisa", async () => {
    const { service, events } = setup({ running: { id: "l1", customerId: "c1" } });
    const r = await service.create(base);
    assert.equal(r.rentalId, "l1");
    assert.equal(r.customerId, "c1");
    assert.equal(r.status, "OPEN");
    assert.deepEqual(events, ["maintenance_request.created"]);
  });

  it("do portal fica na locação e no cliente de quem pediu", async () => {
    const { service } = setup({ running: { id: "outra", customerId: "x" } });
    const r = await service.create({ ...base, origin: "CUSTOMER", rentalId: "l9", requestedByCustomerId: "c9" });
    assert.equal(r.rentalId, "l9");
    assert.equal(r.customerId, "c9");
  });

  it("virou manutenção: só do mesmo veículo, e pode ser cobrado do cliente também", async () => {
    const { service } = setup({ running: { id: "l1", customerId: "c1" } });
    const r = await service.create(base);
    await assert.rejects(service.linkMaintenance(r.id, "m-outro", "u1"), /outro veículo/);
    const done = await service.linkMaintenance(r.id, "m1", "u1");
    assert.equal(done.status, "DONE");
    assert.equal(done.maintenanceId, "m1");
    await assert.rejects(service.linkMaintenance(r.id, "m2", "u1"), /outra manutenção/);
    await assert.rejects(service.linkDebt(r.id, "d-outro", "u1"), /outro cliente/);
    const both = await service.linkDebt(r.id, "d1", "u2");
    assert.equal(both.customerDebtId, "d1");
    assert.equal(both.resolvedByUserId, "u1", "quem resolveu primeiro fica");
  });

  it("dispensar pede o motivo; reabrir volta para aberto; resolvido não reabre nem exclui", async () => {
    const { service } = setup();
    const r = await service.create(base);
    await assert.rejects(service.dismiss(r.id, " ", "u1"), /motivo/);
    const dismissed = await service.dismiss(r.id, "Cliente desistiu", "u1");
    assert.equal(dismissed.status, "DISMISSED");
    await assert.rejects(service.linkMaintenance(r.id, "m1", "u1"), /dispensado/);
    const reopened = await service.reopen(r.id);
    assert.equal(reopened.status, "OPEN");
    assert.equal(reopened.resolutionNote, null);
    await service.linkMaintenance(r.id, "m1", "u1");
    await assert.rejects(service.reopen(r.id), /já virou/);
    await assert.rejects(service.delete(r.id), /em aberto/);
  });
});

describe("pedido de manutenção: aviso depois das fotos", () => {
  it("criar não avisa; o envio concluído avisa uma vez, e o job cobre o que ficou", async () => {
    const { service, events } = setup();
    const sent = new Set<string>();
    const repo = (service as unknown as { repo: Record<string, unknown> }).repo;
    repo.claimSubmitted = async (id: string) => (sent.has(id) ? false : (sent.add(id), true));
    const a = await service.create(base);
    const b = await service.create(base);
    repo.unsubmittedBefore = async () => [a.id, b.id].filter((id) => !sent.has(id));
    assert.deepEqual(events, ["maintenance_request.created", "maintenance_request.created"]);
    assert.equal(await service.submit(a.id), true);
    assert.equal(await service.submit(a.id), false);
    assert.equal(await service.submitStale(new Date()), 1);
    assert.deepEqual(events.filter((e) => e.endsWith("submitted")).length, 2);
  });
});
