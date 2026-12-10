/**
 * The partner sees the customer's rent, never the fine/interest of a late
 * payment (owner, 10/12/2026). The payout reads `buildRentStatement` (the
 * same as the customer's statement): this locks that a weekly charge paid
 * late with a fine counts only its principal there.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Payment } from "../payments/payment.entity";
import type { Rental } from "../rentals/rental.entity";
import { buildRentStatement } from "../rentals/rent-statement";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

const rental = {
  id: "r1",
  startDate: day("2026-11-02"),
  endDate: null,
  handoverAt: day("2026-11-02"),
  rate: 700,
  ratePeriod: "WEEKLY",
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
    status: "RECEIVED",
    amount: 700,
    paidValue: 700,
    referenceDate: null,
    settledByReceipt: false,
    ...p,
  }) as unknown as Payment;

describe("repasse: multa/juros do cliente não chegam ao parceiro", () => {
  const today = day("2026-11-30");

  it("semanal paga atrasada com multa: só o aluguel conta", () => {
    const late = charge({ dueDate: day("2026-11-09"), paidValue: 784, paidAt: day("2026-11-16") });
    const s = buildRentStatement({ rental, charges: [late], today, mode: "OLDEST" })!;
    const paid = s.payments.filter((p) => p.kind === "payment").reduce((a, p) => a + p.amount, 0);
    assert.equal(paid, 700);
  });

  it("paga em dia, o que passa é adiantamento (é aluguel, conta)", () => {
    const early = charge({ dueDate: day("2026-11-09"), paidValue: 800, paidAt: day("2026-11-09") });
    const s = buildRentStatement({ rental, charges: [early], today, mode: "OLDEST" })!;
    const paid = s.payments.filter((p) => p.kind === "payment").reduce((a, p) => a + p.amount, 0);
    assert.equal(paid, 800);
  });
});
