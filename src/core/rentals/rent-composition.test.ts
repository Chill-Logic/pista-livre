import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Payment } from "../payments/payment.entity";
import type { Rental } from "./rental.entity";
import { paidTowardRent } from "./rent-reconciliation";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

const rentalOf = (ratePeriod: "DAILY" | "WEEKLY") =>
  ({
    id: "r1",
    startDate: day("2026-11-02"),
    endDate: null,
    rate: ratePeriod === "DAILY" ? 100 : 450,
    ratePeriod,
    rentBillingTiming: "CYCLE_END",
    billingSkipWeekdays: [],
    billingWaivedDays: [],
    rentCredits: [],
    rateSegments: [],
  }) as unknown as Rental;

const charge = (p: Partial<Payment>) =>
  ({
    id: "p1",
    rentalId: "r1",
    purpose: "RENT",
    status: "RECEIVED",
    dueDate: day("2026-11-10"),
    referenceDate: null,
    ...p,
  }) as unknown as Payment & { dueDate: Date };

describe("composição da cobrança: taxa de condutor fora do aluguel", () => {
  it("diária com taxa: o que passa da diária + taxa é adiantamento (antes a taxa travava)", () => {
    // R$ 100 de diária + R$ 50 de condutor = R$ 150; pagou R$ 250.
    const p = charge({ amount: 150, feesIncluded: 50, paidValue: 250, paidAt: day("2026-11-10") });
    assert.equal(paidTowardRent(rentalOf("DAILY"), p), 200);
  });

  it("a taxa nunca conta como aluguel", () => {
    const p = charge({ amount: 150, feesIncluded: 50, paidValue: 150, paidAt: day("2026-11-10") });
    assert.equal(paidTowardRent(rentalOf("DAILY"), p), 100);
  });

  it("semanal pago atrasado com taxa: o excedente é multa, fora do aluguel", () => {
    const p = charge({ amount: 500, feesIncluded: 50, paidValue: 515, paidAt: day("2026-11-12") });
    assert.equal(paidTowardRent(rentalOf("WEEKLY"), p), 450);
  });

  it("link do saldo: a multa/juros embutida sai e nada vira adiantamento", () => {
    const p = charge({ purpose: "BALANCE", amount: 330, surchargeIncluded: 30, paidValue: 330, paidAt: day("2026-11-10") });
    assert.equal(paidTowardRent(rentalOf("DAILY"), p), 300);
  });
});
