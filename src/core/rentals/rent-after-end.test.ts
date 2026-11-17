import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Payment } from "../payments/payment.entity";
import type { Rental } from "./rental.entity";
import { reconcileRent } from "./rent-reconciliation";
import { buildRentStatement } from "./rent-statement";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

// Diária de R$ 60 de 02/11 a 06/11 (encerrada), sem domingo de folga.
const rental = {
  id: "r1",
  startDate: day("2026-11-02"),
  endDate: day("2026-11-06"),
  handoverAt: day("2026-11-02"),
  rate: 60,
  ratePeriod: "DAILY",
  rentBillingTiming: "CYCLE_END",
  billingSkipWeekdays: [],
  billingWaivedDays: [],
  rentCredits: [],
  rateSegments: [],
  rentReconcileFrom: day("2026-11-02"),
} as unknown as Rental;

const charge = (p: Partial<Payment>): Payment =>
  ({
    id: Math.random().toString(36),
    rentalId: "r1",
    purpose: "RENT",
    status: "PENDING",
    amount: 60,
    paidValue: null,
    paidAt: null,
    referenceDate: null,
    settledByReceipt: false,
    ...p,
  }) as unknown as Payment;

describe("locação encerrada: pagamento depois do fim abate o saldo", () => {
  const today = day("2026-11-20");
  // Cobrança do saldo devedor: vence e é paga DEPOIS do fim da locação.
  const settlement = charge({ dueDate: day("2026-11-27"), amount: 300, status: "RECEIVED", paidValue: 300, paidAt: day("2026-11-20") });

  it("sem o pagamento, deve as 5 diárias", () => {
    assert.equal(reconcileRent({ rental, charges: [], today })?.balance, 300);
  });

  it("com o pagamento feito depois do fim, o saldo zera (conciliação e extrato)", () => {
    assert.equal(reconcileRent({ rental, charges: [settlement], today })?.balance, 0);
    assert.equal(buildRentStatement({ rental, charges: [settlement], today })?.balance, 0);
  });

  it("pix registrado depois do fim também conta", () => {
    const r = reconcileRent({
      rental,
      charges: [],
      receipts: [{ amount: 120, receivedAt: day("2026-11-18") }],
      today,
    });
    assert.equal(r?.balance, 180);
  });
});

describe("cobrança do saldo numa locação ATIVA", () => {
  const active = { ...rental, endDate: null } as unknown as Rental;
  const today = day("2026-11-06");

  it("vence no futuro (validade do link) mas, referente ao início, abate assim que paga", () => {
    const owed = reconcileRent({ rental: active, charges: [], today })?.balance ?? 0;
    assert.ok(owed > 0);
    const saldo = charge({
      dueDate: day("2026-11-13"),
      referenceDate: day("2026-11-02"),
      amount: owed,
      status: "RECEIVED",
      paidValue: owed,
      paidAt: day("2026-11-06"),
    });
    assert.equal(reconcileRent({ rental: active, charges: [saldo], today })?.balance, 0);
    // Pelo vencimento (sem o "referente a"), não abateria nada hoje.
    const semReferencia = { ...saldo, referenceDate: null } as Payment;
    assert.equal(reconcileRent({ rental: active, charges: [semReferencia], today })?.balance, owed);
  });
});

describe("mensal encerrado no meio do ciclo: abonar o último dia", () => {
  // Mensal de R$ 1.500 desde 06/10, encerrada em 07/11: o ciclo 06/11–05/12
  // tem 30 dias, então correram 2 dias (06 e 07) = R$ 100.
  const monthly = {
    ...rental,
    startDate: day("2026-10-06"),
    endDate: day("2026-11-07"),
    handoverAt: day("2026-10-06"),
    rate: 1500,
    ratePeriod: "MONTHLY",
    rentReconcileFrom: day("2026-10-06"),
  } as unknown as Rental;
  const today = day("2026-11-16");
  const paidOctober = charge({ dueDate: day("2026-11-05"), amount: 1500, status: "RECEIVED", paidValue: 1500, paidAt: day("2026-11-05") });

  it("sem abono, deve os 2 dias do último ciclo", () => {
    assert.equal(reconcileRent({ rental: monthly, charges: [paidOctober], today })?.balance, 100);
  });

  it("abonando o 07/11 (devolveu cedo), sai a fração do dia: deve só o 06/11", () => {
    const waived = { ...monthly, billingWaivedDays: [{ date: "2026-11-07", reason: "devolveu cedo" }] } as unknown as Rental;
    assert.equal(reconcileRent({ rental: waived, charges: [paidOctober], today })?.balance, 50);
    assert.equal(buildRentStatement({ rental: waived, charges: [paidOctober], today })?.balance, 50);
  });
});

describe("link do saldo com multa/juros embutidos", () => {
  // Semanal de R$ 400 (pós-pago) desde 02/11, encerrada em 15/11: deve 2 semanas = R$ 800.
  const weekly = {
    ...rental,
    startDate: day("2026-11-02"),
    endDate: day("2026-11-15"),
    handoverAt: day("2026-11-02"),
    rate: 400,
    ratePeriod: "WEEKLY",
    rentReconcileFrom: day("2026-11-02"),
  } as unknown as Rental;
  const today = day("2026-11-16");

  it("pagar R$ 840,93 (com R$ 40,93 embutidos) quita os R$ 800 sem virar adiantamento", () => {
    const link = charge({
      dueDate: day("2026-11-23"),
      referenceDate: day("2026-11-02"),
      amount: 840.93,
      surchargeIncluded: 40.93,
      status: "RECEIVED",
      paidValue: 840.93,
      paidAt: day("2026-11-16"),
    });
    assert.equal(reconcileRent({ rental: weekly, charges: [link], today })?.balance, 0);
    const statement = buildRentStatement({ rental: weekly, charges: [link], today });
    assert.equal(statement?.balance, 0);
    assert.equal(statement?.credit, 0);
  });
});
