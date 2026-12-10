import { test } from "node:test";
import assert from "node:assert/strict";
import { chargeReference, parseChargeReference, rentalIdOfReference } from "./charge-reference";

test("our reference carries the rental and our payment id", () => {
  assert.equal(chargeReference("r1", "p1"), "r1|pay:p1");
  assert.equal(chargeReference(null, "p1"), "pay:p1");
  assert.deepEqual(parseChargeReference("r1|pay:p1"), { rentalId: "r1", paymentId: "p1", linkId: null });
  assert.deepEqual(parseChargeReference("pay:p1"), { rentalId: null, paymentId: "p1", linkId: null });
});

test("old formats still read: bare rental id, payment-link card charge, empty", () => {
  assert.equal(rentalIdOfReference("cm123rental"), "cm123rental");
  assert.deepEqual(parseChargeReference("plink:l1"), { rentalId: null, paymentId: null, linkId: "l1" });
  assert.equal(rentalIdOfReference("plink:l1"), null);
  assert.equal(rentalIdOfReference(null), null);
  assert.equal(rentalIdOfReference(""), null);
});
