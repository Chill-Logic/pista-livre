import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AdditionalDriverService, additionalDriverFeeLine } from "./additional-drivers";
import type { AdditionalDriver, Rental } from "./rental.entity";
import type { Customer } from "../customers/customer.entity";

const NOW = new Date("2026-12-05T15:00:00Z");

function customer(id: string, name: string, validUntil = "2030-01-01"): Customer {
  return {
    id,
    name,
    driverLicense: "123",
    driverLicenseIssuedAt: new Date("2020-01-01"),
    driverLicenseValidUntil: new Date(validUntil),
  } as unknown as Customer;
}

function setup(status: Rental["status"] = "ACTIVE") {
  let rental = {
    id: "r1",
    status,
    startDate: new Date("2026-11-15T00:00:00Z"),
    customer: { id: "lessee", name: "CLEITON", document: "" },
    additionalDrivers: [] as AdditionalDriver[],
  } as unknown as Rental;
  const customers = [customer("pai", "Pai do Cleiton"), customer("velho", "CNH Vencida", "2025-01-01"), customer("lessee", "CLEITON")];
  const service = new AdditionalDriverService({
    rentals: {
      findById: async () => rental,
      updateJsonFields: async (_id: string, mutate: (r: Rental) => { additionalDrivers?: AdditionalDriver[] } | null) => {
        const patch = mutate(rental);
        if (patch?.additionalDrivers) rental = { ...rental, additionalDrivers: patch.additionalDrivers };
        return rental;
      },
    } as never,
    findCustomer: async (id) => customers.find((c) => c.id === id) ?? null,
    now: () => NOW,
  });
  return { service, get: () => rental };
}

describe("condutor adicional", () => {
  it("inclui com R$ 50 pendente, a partir de hoje", async () => {
    const t = setup();
    await t.service.add("r1", { customerId: "pai" }, "u1");
    const [d] = t.get().additionalDrivers;
    assert.equal(d.feeAmount, 50);
    assert.equal(d.feeStatus, "PENDING");
    assert.equal(d.startsAt, "2026-12-05");
  });
  it("barra o locatário, repetido, CNH vencida e locação encerrada", async () => {
    const t = setup();
    await assert.rejects(t.service.add("r1", { customerId: "lessee" }, null), /condutor principal/);
    await assert.rejects(t.service.add("r1", { customerId: "velho" }, null), /CNH/);
    await t.service.add("r1", { customerId: "pai" }, null);
    await assert.rejects(t.service.add("r1", { customerId: "pai" }, null), /já é condutor/);
    await assert.rejects(setup("RETURNED").service.add("r1", { customerId: "pai" }, null), /já acabou/);
  });
  it("taxa entra uma vez só, na próxima cobrança de aluguel", async () => {
    const t = setup();
    await t.service.add("r1", { customerId: "pai" }, null);
    const fees = await t.service.takeForNewRentCharge("r1");
    assert.equal(fees?.amount, 50);
    assert.deepEqual(fees?.lines, ["Condutor adicional — PAI DO CLEITON: R$ 50,00"]);
    // Read only: the charge reservation takes it (same transaction as the charge).
    assert.deepEqual(fees?.driverIds, [t.get().additionalDrivers[0].id]);
    assert.equal(t.get().additionalDrivers[0].feeStatus, "PENDING");
    // Taken by a charge: never again.
    t.get().additionalDrivers = t.get().additionalDrivers.map((d) => ({ ...d, feeStatus: "APPLIED", feePaymentId: "p1" }));
    assert.equal(await t.service.takeForNewRentCharge("r1"), null);
  });
  it("taxa zero não entra em cobrança", async () => {
    const t = setup();
    await t.service.add("r1", { customerId: "pai", feeAmount: 0 }, null);
    assert.equal(t.get().additionalDrivers[0].feeStatus, "NONE");
    assert.equal(await t.service.takeForNewRentCharge("r1"), null);
  });
  it("linha da descrição", () => {
    assert.equal(additionalDriverFeeLine("joão", 49.9), "Condutor adicional — JOÃO: R$ 49,90");
  });
});

describe("rascunho não refeito", () => {
  it("a inclusão vale, e a falha volta como aviso (não some no log)", async () => {
    const t = setup();
    (t.service as unknown as { deps: { afterAdd: () => Promise<void> } }).deps.afterAdd = async () => {
      throw new Error("pdf");
    };
    const out = await t.service.add("r1", { customerId: "pai" }, "u1");
    assert.equal(t.get().additionalDrivers.length, 1);
    assert.match(out.warning ?? "", /não foi refeito/);
  });
  it("sem falha, sem aviso", async () => {
    const out = await setup().service.add("r1", { customerId: "pai" }, "u1");
    assert.equal(out.warning, null);
  });
});

describe("dispensar a taxa do condutor", () => {
  it("a pendente vira dispensada e não entra na cobrança", async () => {
    const { service, get } = setup();
    await service.add("r1", { customerId: "pai" }, "u1");
    const id = get().additionalDrivers[0].id;
    const waived = await service.waiveFee("r1", id, "u2");
    assert.equal(waived.feeStatus, "WAIVED");
    assert.equal(waived.feeWaivedByUserId, "u2");
    assert.equal(await service.takeForNewRentCharge("r1"), null);
    // De novo: nada muda.
    assert.equal((await service.waiveFee("r1", id, "u2")).feeStatus, "WAIVED");
  });

  it("a já cobrada não se dispensa por aqui", async () => {
    const { service, get } = setup();
    await service.add("r1", { customerId: "pai" }, "u1");
    get().additionalDrivers = get().additionalDrivers.map((d) => ({ ...d, feeStatus: "APPLIED", feePaymentId: "pay1" }));
    await assert.rejects(service.waiveFee("r1", get().additionalDrivers[0].id, "u2"), /já entrou numa cobrança/);
  });
});
