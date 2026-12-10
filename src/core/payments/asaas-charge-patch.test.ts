import { test } from "node:test";
import assert from "node:assert/strict";
import { asaasChargeToPaymentPatch, importedChargePrincipal } from "./asaas-charge-patch";
import { paymentAmounts, type Payment } from "./payment.entity";

test("settled: records what/when was paid, keeps the original amount and due date", () => {
  const patch = asaasChargeToPaymentPatch({
    status: "RECEIVED",
    value: 520.4,
    netValue: 518.41,
    dueDate: "2026-12-01",
    paymentDate: "2026-12-03",
    clientPaymentDate: "2026-12-02",
  });
  assert.equal(patch.status, "RECEIVED");
  assert.equal(patch.paidValue, 520.4);
  assert.equal(patch.netValue, 518.41);
  assert.equal(patch.paidAt?.toISOString().slice(0, 10), "2026-12-03");
  assert.equal(patch.amount, undefined);
  assert.equal(patch.dueDate, undefined);
});

test("settled without paymentDate: client payment, then confirmation; none = leave paidAt alone", () => {
  assert.equal(
    asaasChargeToPaymentPatch({ status: "CONFIRMED", value: 10, clientPaymentDate: "2026-12-02" }).paidAt
      ?.toISOString()
      .slice(0, 10),
    "2026-12-02",
  );
  assert.equal(
    asaasChargeToPaymentPatch({ status: "CONFIRMED", value: 10, confirmedDate: "2026-12-04" }).paidAt
      ?.toISOString()
      .slice(0, 10),
    "2026-12-04",
  );
  // Never "now": no date reported keeps what we have.
  assert.equal("paidAt" in asaasChargeToPaymentPatch({ status: "RECEIVED", value: 10 }), false);
});

test("open: follows the provider's edits, by the principal (never a mutated value)", () => {
  const patch = asaasChargeToPaymentPatch({
    status: "PENDING",
    value: 450,
    dueDate: "2026-12-10",
    invoiceUrl: "https://x",
    finePercent: 2,
    interestPercent: 1,
  });
  assert.deepEqual(
    { ...patch, dueDate: patch.dueDate?.toISOString().slice(0, 10) },
    { status: "PENDING", amount: 450, dueDate: "2026-12-10", invoiceUrl: "https://x", finePercent: 2, interestPercent: 1 },
  );
  assert.equal(asaasChargeToPaymentPatch({ status: "OVERDUE", value: 500, originalValue: 531.25 }).amount, 531.25);
});

test("imported principal: settled late drops the surcharge; received for less keeps the original", () => {
  assert.equal(importedChargePrincipal({ status: "RECEIVED", value: 459.9, interestValue: 9.9 }), 450);
  assert.equal(importedChargePrincipal({ status: "RECEIVED_IN_CASH", value: 500, originalValue: 531.25 }), 531.25);
  assert.equal(importedChargePrincipal({ status: "PENDING", value: 450 }), 450);
});

const charge = (over: Partial<Payment>): Payment => ({
  id: "p1", rentalId: "r1", provider: "asaas", externalId: "pay_1", externalReference: "r1", purpose: "RENT",
  label: null, method: "PIX", status: "OVERDUE", amount: 100, dueDate: new Date("2026-11-01T00:00:00Z"),
  referenceDate: null, invoiceUrl: null, customerId: "c1", finePercent: null, interestPercent: null,
  paidValue: null, netValue: null, paidAt: null, settledByReceipt: false, acceptsCard: false,
  cardInstallments: false, cardPassFees: true, cardPassInstallmentFee: true, cardPassAnticipation: false,
  createdAt: new Date("2026-11-01T00:00:00Z"), ...over,
});

test("read: unknown percents (imported) accrue nothing; known ones accrue", () => {
  const now = new Date("2026-12-01T15:00:00Z");
  assert.equal(paymentAmounts(charge({}), now).surcharge, 0);
  assert.equal(paymentAmounts(charge({ finePercent: 2, interestPercent: 1 }), now).surcharge, 3);
});
