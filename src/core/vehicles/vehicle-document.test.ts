import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  chassisCheckDigitMatches,
  documentYear,
  isValidPlate,
  isValidRenavam,
  normalizePlate,
  titleCase,
} from "./vehicle-document";

describe("vehicle document checks", () => {
  it("accepts old and Mercosul plates", () => {
    assert.equal(isValidPlate(normalizePlate("vcj-0f08")), true);
    assert.equal(isValidPlate("ABC1234"), true);
    assert.equal(isValidPlate("AB1C234"), false);
  });

  it("checks the RENAVAM digit (a real CRLV-e)", () => {
    assert.equal(isValidRenavam("01516120873"), true);
    assert.equal(isValidRenavam("01516120874"), false);
    // 9-digit numbers are zero-padded to 11.
    assert.equal(isValidRenavam("516120873".padStart(9, "0")), isValidRenavam("00516120873"));
  });

  it("checks the VIN digit without requiring it", () => {
    assert.equal(chassisCheckDigitMatches("9C6RG9910T0102723"), true);
    assert.equal(chassisCheckDigitMatches("9C6RG9911T0102723"), false);
    assert.equal(chassisCheckDigitMatches("9C6RG9910T010272"), false);
  });

  it("normalizes what the document prints in caps", () => {
    assert.equal(titleCase("VERMELHA"), "Vermelha");
    assert.equal(titleCase("PISTA LIVRE LOCACOES LTDA"), "Pista Livre Locacoes Ltda");
    assert.equal(documentYear("2026"), 2026);
    assert.equal(documentYear(""), null);
  });
});
