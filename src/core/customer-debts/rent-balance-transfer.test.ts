import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Payment } from "../payments/payment.entity";
import type { Rental } from "../rentals/rental.entity";
import { RentalService } from "../rentals/rental.service";
import type { CustomerDebt, CustomerDebtPayment } from "./customer-debt.entity";
import { CustomerDebtService } from "./customer-debt.service";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

// Diária de R$ 85 (R$ 35 dela para débito, por dia) de 02/11 a 11/11,
// encerrada, sem domingo de folga: 10 diárias = R$ 850, pagas R$ 170.
function setup(withSinistro = true) {
  const rental = {
    id: "r1",
    code: "LOC-TESTE",
    status: "RETURNED",
    customer: { id: "c1" },
    startDate: day("2026-11-02"),
    endDate: day("2026-11-11"),
    handoverAt: day("2026-11-02"),
    rate: 85,
    ratePeriod: "DAILY",
    rentBillingTiming: "CYCLE_END",
    billingSkipWeekdays: [],
    billingWaivedDays: [],
    rentCredits: [],
    rateSegments: [
      { from: "2026-11-02", rate: 85, ratePeriod: "DAILY", debtShare: 35, debtSharePeriod: "DAILY" },
    ],
    rentReconcileFrom: day("2026-11-02"),
  } as unknown as Rental;
  const rentals = new Map([[rental.id, rental]]);
  const charges: Payment[] = [
    {
      id: "p1", rentalId: "r1", purpose: "RENT", status: "RECEIVED", amount: 170,
      paidValue: 170, paidAt: day("2026-11-03"), dueDate: day("2026-11-03"),
      referenceDate: null, settledByReceipt: false, finePercent: 0, interestPercent: 0,
    } as unknown as Payment,
  ];
  const debts = new Map<string, CustomerDebt>();
  if (withSinistro) {
    debts.set("sinistro", {
      id: "sinistro", customerId: "c1", origin: "CLAIM", description: null, amount: 1000,
      incurredAt: day("2026-10-01"), startsAt: day("2026-10-01"), notes: null,
      maintenanceId: null, expenseId: null, createdByUserId: null, createdAt: day("2026-10-01"),
    });
  }
  let seq = 0;
  const rentalRepo = {
    findById: async (id: string) => rentals.get(id) ?? null,
    listByCustomer: async () => [...rentals.values()],
    updateJsonFields: async (id: string, mutate: (r: Rental) => { rentCredits?: Rental["rentCredits"] } | null) => {
      const patch = mutate(rentals.get(id)!);
      if (patch?.rentCredits) rentals.set(id, { ...rentals.get(id)!, rentCredits: patch.rentCredits } as Rental);
      return rentals.get(id)!;
    },
  };
  const setCredits = (id: string, mutate: (c: Rental["rentCredits"]) => Rental["rentCredits"]) =>
    rentals.set(id, { ...rentals.get(id)!, rentCredits: mutate(rentals.get(id)!.rentCredits) } as Rental);
  const debtRepo = {
    create: async (data: Omit<CustomerDebt, "id" | "createdAt">) => {
      const d = { ...data, id: `d${++seq}`, createdAt: new Date() } as CustomerDebt;
      debts.set(d.id, d);
      return d;
    },
    update: async (id: string, data: Partial<CustomerDebt>) => {
      const d = { ...debts.get(id)!, ...data };
      debts.set(id, d);
      return d;
    },
    findById: async (id: string) => debts.get(id) ?? null,
    listByCustomer: async () => [...debts.values()],
    delete: async (id: string) => void debts.delete(id),
    // The transaction of the real repository: both writes or none.
    createWithRentCredit: async (
      data: Omit<CustomerDebt, "id" | "createdAt">,
      rentalId: string,
      credit: Rental["rentCredits"][number],
    ) => {
      const d = { ...data, id: `d${++seq}`, createdAt: new Date() } as CustomerDebt;
      debts.set(d.id, d);
      setCredits(rentalId, (c) => [...c, { ...credit, debtId: d.id }]);
      return d;
    },
    deleteWithRentCredit: async (id: string, rentalId: string, creditId: string) => {
      setCredits(rentalId, (c) => c.filter((x) => x.id !== creditId));
      debts.delete(id);
    },
    listPayments: async () => [] as CustomerDebtPayment[],
  };
  const service = new CustomerDebtService(
    debtRepo as never,
    rentalRepo as never,
    { listByRental: async () => charges } as never,
    { listByRental: async () => [] } as never,
  );
  return { service, rentals, debts, rentalRepo };
}

describe("saldo de aluguel da locação encerrada", () => {
  it("aparece calculado nos débitos do cliente, sem gravar débito", async () => {
    const { service, debts } = setup();
    const o = await service.overview("c1");
    assert.deepEqual(o.rentBalances.map((r) => [r.code, r.balance]), [["LOC-TESTE", 680]]);
    assert.equal(debts.size, 1);
    // R$ 170 pagos = 2 diárias inteiras → R$ 70 abateram o sinistro.
    assert.equal(o.totalBalance, 930);
    assert.equal(o.totalOwed, 1610);
  });

  it("transferir zera a locação, cria o débito e não muda o total devido", async () => {
    const { service, rentals } = setup();
    const debt = await service.transferRentBalance("r1", {}, "u1");
    assert.equal(debt.amount, 680);
    assert.equal(debt.origin, "SETTLEMENT");
    assert.equal(rentals.get("r1")!.rentCredits[0].debtId, debt.id);
    const o = await service.overview("c1");
    assert.deepEqual(o.rentBalances, []);
    // O sinistro NÃO baixa com o desconto da transferência.
    assert.equal(o.standings.find((s) => s.debt.id === "sinistro")!.balance, 930);
    assert.equal(o.totalOwed, 1610);
    assert.deepEqual(o.transferredFrom[debt.id], { rentalId: "r1", code: "LOC-TESTE" });
  });

  it("não transfere duas vezes nem de locação que não está encerrada", async () => {
    const { service, rentals } = setup();
    await service.transferRentBalance("r1", {}, null);
    await assert.rejects(service.transferRentBalance("r1", {}, null), /não tem saldo/);
    rentals.set("r1", { ...rentals.get("r1")!, status: "ACTIVE" } as Rental);
    await assert.rejects(service.transferRentBalance("r1", {}, null), /encerrada/);
  });

  it("excluir o débito devolve o saldo à locação; o valor não se edita", async () => {
    const { service, rentals } = setup(false);
    const debt = await service.transferRentBalance("r1", {}, null);
    await assert.rejects(
      service.update(debt.id, {
        origin: "SETTLEMENT", amount: 500, incurredAt: "2026-11-11", startsAt: "2026-11-19",
      }),
      /o valor não muda/,
    );
    await service.delete(debt.id);
    assert.deepEqual(rentals.get("r1")!.rentCredits, []);
    assert.equal((await service.overview("c1")).rentBalances[0].balance, 680);
  });

  it("o desconto da transferência não sai pela tela de descontos da locação", async () => {
    const { service, rentalRepo } = setup(false);
    await service.transferRentBalance("r1", {}, null);
    const rentalService = Object.create(RentalService.prototype) as RentalService;
    Object.assign(rentalService, { repo: rentalRepo, getById: rentalRepo.findById });
    const credit = (await rentalRepo.findById("r1"))!.rentCredits[0];
    await assert.rejects(rentalService.removeRentCredit("r1", credit.id), /exclua o débito/);
  });
});
