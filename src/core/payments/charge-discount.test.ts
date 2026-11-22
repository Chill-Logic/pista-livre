import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ChargeDiscountService, type ChargeDiscount, type ChargeDiscountStore } from "./charge-discount";
import type { Payment } from "./payment.entity";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const charge = (over: Partial<Payment>): Payment => ({
  id: "p1", rentalId: "r1", provider: "asaas", externalId: "pay_1", externalReference: "r1", purpose: "RENT",
  label: null, method: "PIX", status: "RECEIVED", amount: 1600, dueDate: d("2026-11-05"), referenceDate: null,
  invoiceUrl: null, customerId: "c1", finePercent: 10, interestPercent: 1, paidValue: 1760.53, netValue: 1758.54,
  paidAt: new Date("2026-11-06T15:00:00Z"), settledByReceipt: false, acceptsCard: false, cardInstallments: false,
  cardPassFees: true, cardPassInstallmentFee: true, cardPassAnticipation: false, createdAt: d("2026-11-02"),
  ...over,
});

function setup(charges: Payment[]) {
  const rows: ChargeDiscount[] = [];
  const store: ChargeDiscountStore = {
    findBySource: async (id) => rows.find((r) => r.sourcePaymentId === id) ?? null,
    listBySources: async (ids) => rows.filter((r) => ids.includes(r.sourcePaymentId)),
    listPending: async (rentalId) => rows.filter((r) => r.rentalId === rentalId && r.status === "PENDING"),
    listPendingAll: async () => rows.filter((r) => r.status === "PENDING"),
    create: async (data) => {
      const row: ChargeDiscount = {
        ...data, id: `cd${rows.length + 1}`, status: "PENDING", appliedPaymentId: null, rentCreditId: null,
        createdAt: new Date(), appliedAt: null,
      };
      rows.push(row);
      return row;
    },
    markApplied: async (id, data) => {
      const row = rows.find((r) => r.id === id)!;
      Object.assign(row, { status: "APPLIED", ...data, appliedAt: new Date() });
    },
  };
  const amounts: [string, number, string, string][] = [];
  const fines: [string, number][] = [];
  const credits: { rentalId: string; date: string; amount: number; reason: string }[] = [];
  const service = new ChargeDiscountService({
    store,
    source: { candidates: async () => charges.map((payment) => ({ payment, customerName: "Rafael", rentalCode: "LOC-O45TWLJQ" })) },
    findPayment: async (id) => charges.find((c) => c.id === id) ?? null,
    listRentalCharges: async () => charges,
    updateChargeAmount: async (id, amount, due, line) => void amounts.push([id, amount, due, line]),
    updateChargeFine: async (id, fine) => void fines.push([id, fine]),
    addRentCredit: async (rentalId, c) => {
      credits.push({ rentalId, ...c });
      return { id: `rc${credits.length}` };
    },
    ruleFinePercent: 2,
    today: () => d("2026-11-21"),
  });
  return { service, rows, amounts, fines, credits };
}

describe("devolver a multa acima da regra", () => {
  it("lista o que pagou a mais e o que está em aberto com 10%", async () => {
    const t = setup([charge({}), charge({ id: "p2", status: "OVERDUE", paidValue: null, paidAt: null }), charge({ id: "p3", finePercent: 2 })]);
    const items = await t.service.list();
    assert.deepEqual(items.map((i) => [i.paymentId, i.review.kind]), [["p1", "paid"], ["p2", "open"]]);
    assert.equal(items[0].review.kind === "paid" && items[0].review.excess, 128);
  });

  it("vencida com 10%: a diferença da multa já vai de desconto na próxima cobrança", async () => {
    const late = charge({ id: "p2", status: "OVERDUE", amount: 400, dueDate: d("2026-11-09"), paidValue: null, paidAt: null });
    const next = charge({ id: "p3", status: "PENDING", amount: 400, dueDate: d("2026-11-23"), paidValue: null, paidAt: null, finePercent: 2 });
    const t = setup([late, next]);
    assert.deepEqual(await t.service.discountNext("p2", "u1"), { status: "APPLIED", amount: 32, appliedTo: "p3" });
    assert.deepEqual(t.amounts, [["p3", 368, "2026-11-23", "Desconto referente ao ajuste da multa de 09/11 (2%): R$ 32,00"]]);
    // Paga depois com 10%: aparece como já descontada, sem dar de novo.
    Object.assign(late, { status: "RECEIVED", paidValue: 443.6, paidAt: d("2026-11-21") });
    const item = (await t.service.list()).find((i) => i.paymentId === "p2");
    assert.equal(item?.review.kind, "paid");
    assert.equal(item?.discount?.status, "APPLIED");
    await assert.rejects(t.service.discountNext("p2", "u1"), /já foi descontada/);
  });

  it("em aberto e ainda não vencida: ajusta a multa, não desconta", async () => {
    const t = setup([charge({ status: "PENDING", dueDate: d("2026-11-23"), paidValue: null, paidAt: null })]);
    await assert.rejects(t.service.discountNext("p1", "u1"), /ajuste a multa/);
  });

  it("sem próxima cobrança ainda: fica pendente para o robô", async () => {
    const t = setup([charge({})]);
    assert.deepEqual(await t.service.discountNext("p1", "u1"), { status: "PENDING", amount: 128, appliedTo: null });
    assert.equal(t.rows[0].reason, "Ajuste da multa de 05/11 (2%)");
    assert.equal(t.amounts.length, 0);
  });

  it("o robô emite a próxima: sai com R$ 128 a menos e o desconto entra no extrato", async () => {
    const t = setup([charge({})]);
    await t.service.discountNext("p1", "u1");
    const taken = await t.service.takeForNewRentCharge("r1", 1600);
    assert.equal(taken?.amount, 1472);
    assert.deepEqual(taken?.lines, ["Desconto referente ao ajuste da multa de 05/11 (2%): R$ 128,00"]);
    await taken!.commit(charge({ id: "p9", status: "PENDING", dueDate: d("2026-12-05"), paidValue: null, paidAt: null, amount: 1472 }));
    assert.deepEqual(t.credits, [{ rentalId: "r1", date: "2026-12-05", amount: 128, reason: "Ajuste da multa de 05/11 (2%)", showInReport: true }]);
    assert.equal(t.rows[0].status, "APPLIED");
    assert.equal(t.rows[0].appliedPaymentId, "p9");
    assert.equal(await t.service.takeForNewRentCharge("r1", 1600), null);
  });

  it("próxima cobrança já emitida: o valor dela cai na hora", async () => {
    const next = charge({ id: "p9", status: "PENDING", dueDate: d("2026-12-05"), paidValue: null, paidAt: null });
    const t = setup([charge({}), next]);
    assert.deepEqual(await t.service.discountNext("p1", "u1"), { status: "APPLIED", amount: 128, appliedTo: "p9" });
    assert.deepEqual(t.amounts, [["p9", 1472, "2026-12-05", "Desconto referente ao ajuste da multa de 05/11 (2%): R$ 128,00"]]);
    assert.equal(t.credits[0].date, "2026-12-05");
  });

  it("nunca devolve duas vezes", async () => {
    const t = setup([charge({})]);
    await t.service.discountNext("p1", "u1");
    await assert.rejects(t.service.discountNext("p1", "u1"), /já foi descontada/);
  });

  it("em aberto: ajusta a multa para 2%", async () => {
    const t = setup([
      charge({ id: "p2", status: "PENDING", dueDate: d("2026-11-23"), paidValue: null, paidAt: null }),
      charge({ id: "p3", status: "OVERDUE", dueDate: d("2026-11-09"), paidValue: null, paidAt: null }),
    ]);
    await t.service.adjustOpen("p2");
    assert.deepEqual(t.fines, [["p2", 2]]);
    await assert.rejects(t.service.adjustOpen("p3"), /já venceu/);
  });
});

describe("descrição da cobrança com os descontos", () => {
  it("uma linha por desconto, embaixo da descrição, cortada em 500", async () => {
    const { withLines } = await import("./billing.service");
    assert.equal(
      withLines("ALUGUEL MENSAL · LOC-1", ["Desconto referente ao ajuste da multa de 05/11 (2%): R$ 128,00", "Desconto referente ao ajuste da multa de 12/11 (2%): R$ 32,00"]),
      "ALUGUEL MENSAL · LOC-1\nDesconto referente ao ajuste da multa de 05/11 (2%): R$ 128,00\nDesconto referente ao ajuste da multa de 12/11 (2%): R$ 32,00",
    );
    assert.equal(withLines(undefined, ["x"]), "x");
    assert.equal(withLines("a".repeat(600), ["b"])?.length, 500);
  });
});
