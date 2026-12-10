import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fineAdjustmentReason, fineReview, givableAmount, totalGivable } from "./fine-review";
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

describe("multa acima da regra", () => {
  it("o caso do Rafael: R$ 1.600 pagos 1 dia depois com 10% → devolve R$ 128,00", () => {
    assert.deepEqual(fineReview(charge({}), 2), {
      kind: "paid",
      finePercent: 10,
      ruleFinePercent: 2,
      charged: 160.53,
      allowed: 32.53,
      excess: 128,
    });
  });

  it("pagamento gravado à meia-noite UTC (como o banco guarda) conta o dia certo", () => {
    const r = fineReview(charge({ paidAt: d("2026-11-06") }), 2);
    assert.equal(r?.kind === "paid" && r.allowed, 32.53);
    assert.equal(r?.kind === "paid" && r.excess, 128);
  });

  it("em aberto com 10%: ajustar para 2% antes de pagar", () => {
    assert.deepEqual(fineReview(charge({ status: "PENDING", dueDate: d("2026-11-23"), paidValue: null, paidAt: null }), 2, d("2026-11-21")), {
      kind: "open",
      finePercent: 10,
      ruleFinePercent: 2,
      overdue: false,
      excess: 128,
    });
    // Vencida: o Asaas não deixa mudar; fica para devolver depois de paga.
    const late = fineReview(charge({ status: "PENDING", dueDate: d("2026-11-09"), paidValue: null, paidAt: null }), 2, d("2026-11-21"));
    assert.equal(late?.kind === "open" && late.overdue, true);
    // Caso Willamys: R$ 400 com 10% → R$ 32 de multa acima da regra.
    const willamys = fineReview(charge({ status: "OVERDUE", amount: 400, dueDate: d("2026-11-09"), paidValue: null, paidAt: null }), 2, d("2026-11-21"));
    assert.equal(willamys?.kind === "open" && willamys.excess, 32);
  });

  it("nada a revisar: multa dentro da regra, paga em dia, diária sem multa, estornada", () => {
    assert.equal(fineReview(charge({ finePercent: 2, paidValue: 1632.53 }), 2), null);
    assert.equal(fineReview(charge({ paidValue: 1600, paidAt: d("2026-11-05") }), 2), null);
    assert.equal(fineReview(charge({ finePercent: 0, interestPercent: 0 }), 2), null);
    assert.equal(fineReview(charge({ status: "REFUNDED" }), 2), null);
  });

  it("pagou a mais que só a regra explica (valor redondo com 2% e juros): nada a devolver", () => {
    assert.equal(fineReview(charge({ paidValue: 1632.5 }), 2), null);
  });

  it("o motivo leva o dia do vencimento e a regra", () => {
    assert.equal(fineAdjustmentReason(charge({}), 2), "Ajuste da multa de 05/11 (2%)");
  });
});

describe("o que dá para devolver agora (givable)", () => {
  const paid = { kind: "paid", finePercent: 10, ruleFinePercent: 2, charged: 60, allowed: 12, excess: 48 } as const;
  const openOnTime = { kind: "open", finePercent: 10, ruleFinePercent: 2, overdue: false, excess: 48 } as const;
  const openLate = { ...openOnTime, overdue: true };

  it("paga: o excesso; já com desconto: nada", () => {
    assert.equal(givableAmount(paid, false), 48);
    assert.equal(givableAmount(paid, true), 0);
  });

  it("em aberto: só depois de vencida (antes, ajusta a multa no Asaas)", () => {
    assert.equal(givableAmount(openOnTime, false), 0);
    assert.equal(givableAmount(openLate, false), 48);
  });

  it("total arredondado em centavos", () => {
    assert.equal(totalGivable([{ givable: 0.1 }, { givable: 0.2 }]), 0.3);
  });
});
