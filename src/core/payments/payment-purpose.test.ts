import { test } from "node:test";
import assert from "node:assert/strict";
import { ISSUABLE_PAYMENT_PURPOSES, isRentLike, type Payment } from "./payment.entity";
import { rentChargesInPeriod } from "../rentals/rent-reconciliation";

const charge = (over: Partial<Payment>): Payment => ({
  id: "p1", rentalId: "r1", provider: "asaas", externalId: "pay_1", externalReference: "r1", purpose: "RENT",
  label: null, method: "PIX", status: "PENDING", amount: 100, dueDate: new Date("2026-11-10T00:00:00Z"),
  referenceDate: null, invoiceUrl: null, customerId: "c1", finePercent: 2, interestPercent: 1,
  paidValue: null, netValue: null, paidAt: null, settledByReceipt: false, acceptsCard: false,
  cardInstallments: false, cardPassFees: true, cardPassInstallmentFee: true, cardPassAnticipation: false,
  createdAt: new Date("2026-11-01T00:00:00Z"), ...over,
});

test("BALANCE pays rent but is not issued by hand", () => {
  assert.equal(isRentLike("RENT"), true);
  assert.equal(isRentLike("BALANCE"), true);
  assert.equal(isRentLike("CAUTION"), false);
  assert.equal((ISSUABLE_PAYMENT_PURPOSES as readonly string[]).includes("BALANCE"), false);
});

test("the balance-link charge counts as rent in the period (by its vigência)", () => {
  const from = new Date("2026-11-01T00:00:00Z");
  const through = new Date("2026-11-30T00:00:00Z");
  const balance = charge({
    id: "b1",
    purpose: "BALANCE",
    dueDate: new Date("2026-12-15T00:00:00Z"),
    referenceDate: new Date("2026-11-01T00:00:00Z"),
  });
  const ids = rentChargesInPeriod([charge({}), balance, charge({ id: "c9", purpose: "CAUTION" })], from, through).map((c) => c.id);
  assert.deepEqual(ids, ["p1", "b1"]);
});
