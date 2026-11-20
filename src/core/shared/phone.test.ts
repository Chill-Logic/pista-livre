import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatBrPhone, isValidBrPhone, phoneDigits, samePhone } from "./phone";

describe("phone", () => {
  it("accepts the number with or without the country code", () => {
    assert.equal(phoneDigits("+55 (21) 98765-4321"), "21987654321");
    assert.equal(phoneDigits("5521987654321"), "21987654321");
    assert.equal(phoneDigits("(21) 98765-4321"), "21987654321");
    assert.equal(formatBrPhone("+55 21 98765 4321"), "(21) 98765-4321");
  });
  it("landline with DDI too", () => {
    assert.equal(formatBrPhone("552134567890"), "(21) 3456-7890");
    assert.equal(isValidBrPhone("552134567890"), true);
  });
  it("refuses a number that cannot exist (DDI typed as DDD: LOC-C59FGOHL)", () => {
    assert.equal(isValidBrPhone("(55) 21987-4195"), false);
  });
  it("mobile starts with 9, landline with 2-5", () => {
    assert.equal(isValidBrPhone("(21) 98765-4321"), true);
    assert.equal(isValidBrPhone("(21) 3456-7890"), true);
    assert.equal(isValidBrPhone("(21) 88765-4321"), false);
    assert.equal(isValidBrPhone("(21) 9765-4321"), false);
  });
});

describe("samePhone", () => {
  it("matches the WhatsApp number with the stored one", () => {
    assert.equal(samePhone("5521993710218", "21993710218"), true);
    assert.equal(samePhone("5521993710218", "(21) 99371-0218"), true);
  });

  it("matches a mobile WhatsApp sends without the 9th digit", () => {
    assert.equal(samePhone("552193710218", "(21) 99371-0218"), true);
  });

  it("does not match other numbers or empty values", () => {
    assert.equal(samePhone("5521993710218", "21993710219"), false);
    assert.equal(samePhone("", ""), false);
    assert.equal(samePhone("2133334444", "21933334444"), false);
  });
});
