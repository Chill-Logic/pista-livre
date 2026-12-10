import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { customerRegisteredPaidBy, maintenancePayer, paidByCustomer } from "./maintenance-payer";

describe("maintenancePayer", () => {
  it("company-paid ignores reimbursement requests", () => {
    assert.equal(maintenancePayer("COMPANY", []), "COMPANY");
    assert.equal(maintenancePayer("COMPANY", ["PAID"]), "COMPANY");
  });

  it("customer-paid folds in the reimbursement state (same rule payerOf had)", () => {
    assert.equal(maintenancePayer("CUSTOMER_REIMBURSABLE", ["REJECTED", "PAID"]), "CUSTOMER_REIMBURSED");
    assert.equal(maintenancePayer("CUSTOMER_REIMBURSABLE", ["PENDING"]), "CUSTOMER_PENDING");
    assert.equal(maintenancePayer("CUSTOMER_REIMBURSABLE", ["APPROVED"]), "CUSTOMER_PENDING");
    assert.equal(maintenancePayer("CUSTOMER_REIMBURSABLE", ["REJECTED", "FAILED"]), "CUSTOMER_NOT_REIMBURSED");
    assert.equal(maintenancePayer("CUSTOMER_REIMBURSABLE", []), "CUSTOMER_NOT_REIMBURSED");
    assert.equal(maintenancePayer("CUSTOMER", []), "CUSTOMER_NOT_REIMBURSED");
  });

  it("paidByCustomer", () => {
    assert.equal(paidByCustomer("COMPANY"), false);
    assert.equal(paidByCustomer("CUSTOMER"), true);
    assert.equal(paidByCustomer("CUSTOMER_REIMBURSABLE"), true);
  });

  it("customer-registered default follows the rental's maintenance rule", () => {
    assert.equal(customerRegisteredPaidBy("CUSTOMER_OIL"), "CUSTOMER");
    assert.equal(customerRegisteredPaidBy("COMPANY"), "CUSTOMER_REIMBURSABLE");
    assert.equal(customerRegisteredPaidBy(null), "CUSTOMER_REIMBURSABLE");
  });
});
