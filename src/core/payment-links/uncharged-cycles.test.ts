import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Payment } from "../payments/payment.entity";
import { buildRentStatement } from "../rentals/rent-statement";
import type { Rental } from "../rentals/rental.entity";
import { unchargedPeriods } from "./uncharged-cycles";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

// Mensal de R$ 1.500 desde 06/10, encerrada em 07/11: o pedaço 06–07/11 nunca virou cobrança.
const rental = {
  id: "r1",
  startDate: day("2026-10-06"),
  endDate: day("2026-11-07"),
  handoverAt: day("2026-10-06"),
  rate: 1500,
  ratePeriod: "MONTHLY",
  rentBillingTiming: "CYCLE_END",
  billingSkipWeekdays: [],
  billingWaivedDays: [],
  rentCredits: [],
  rateSegments: [],
  rentReconcileFrom: day("2026-10-06"),
} as unknown as Rental;

const october = {
  id: "c1",
  rentalId: "r1",
  purpose: "RENT",
  status: "PENDING",
  amount: 1500,
  dueDate: day("2026-11-05"),
  referenceDate: null,
  paidValue: null,
  paidAt: null,
  settledByReceipt: false,
} as unknown as Payment;

const today = day("2026-11-16");

describe("saldo sem cobrança na prévia do link", () => {
  it("o pedaço final do mensal aparece; o mês com cobrança não", () => {
    const statement = buildRentStatement({ rental, charges: [october], today })!;
    assert.deepEqual(unchargedPeriods(statement, [october]), [{ from: "2026-11-06", to: "2026-11-07", amount: 100 }]);
  });

  it("dia abonado sai da faixa e do valor", () => {
    const waived = { ...rental, billingWaivedDays: [{ date: "2026-11-07", reason: "devolveu cedo" }] } as unknown as Rental;
    const statement = buildRentStatement({ rental: waived, charges: [october], today })!;
    assert.deepEqual(unchargedPeriods(statement, [october]), [{ from: "2026-11-06", to: "2026-11-06", amount: 50 }]);
  });
});
