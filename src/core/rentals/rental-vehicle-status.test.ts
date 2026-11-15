import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { vehicleStatusForRental } from "./rental-vehicle-status";

describe("vehicleStatusForRental", () => {
  it("leaves a draft alone", () => {
    assert.equal(vehicleStatusForRental("DRAFT", false), null);
    assert.equal(vehicleStatusForRental("DRAFT", true), null);
  });
  it("is 'em contratação' before the signature with nothing paid", () => {
    assert.equal(vehicleStatusForRental("RESERVED", false), "IN_CONTRACTING");
    assert.equal(vehicleStatusForRental("CONTRACT_PENDING", false), "IN_CONTRACTING");
  });
  it("is reserved before the signature once something was paid", () => {
    assert.equal(vehicleStatusForRental("CONTRACT_PENDING", true), "RESERVED");
  });
  it("is reserved after the signature until the vehicle is picked up", () => {
    for (const s of ["SIGNED", "AWAITING_CAUTION", "AWAITING_DELIVERY"] as const) {
      assert.equal(vehicleStatusForRental(s, false), "RESERVED");
    }
  });
  it("is rented from the handover (active) on", () => {
    assert.equal(vehicleStatusForRental("ACTIVE", false), "RENTED");
  });
  it("frees the vehicle when the rental is over", () => {
    for (const s of ["RETURNED", "CANCELLED", "WITHDRAWN"] as const) {
      assert.equal(vehicleStatusForRental(s, true), "AVAILABLE");
    }
  });
});
