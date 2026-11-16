import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handoverWarning } from "./handover-warning";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("handoverWarning", () => {
  it("no handover yet: nothing to warn", () => {
    assert.equal(handoverWarning({ status: "SIGNED", handoverAt: null, signedAt: null }), null);
  });
  it("handed over without a signed contract", () => {
    assert.deepEqual(
      handoverWarning({ status: "ACTIVE", handoverAt: day("2026-11-14"), signedAt: null }),
      { kind: "UNSIGNED", handoverOn: "2026-11-14" },
    );
  });
  it("handed over before the signature day", () => {
    assert.deepEqual(
      handoverWarning({
        status: "ACTIVE",
        handoverAt: day("2026-11-12"),
        signedAt: new Date("2026-11-13T15:00:00.000Z"),
      }),
      { kind: "BEFORE_SIGNATURE", handoverOn: "2026-11-12", signedOn: "2026-11-13" },
    );
  });
  it("same day or after the signature is fine", () => {
    const signedAt = new Date("2026-11-13T15:00:00.000Z");
    assert.equal(handoverWarning({ status: "ACTIVE", handoverAt: day("2026-11-13"), signedAt }), null);
    assert.equal(handoverWarning({ status: "ACTIVE", handoverAt: day("2026-11-15"), signedAt }), null);
  });
  it("the signature day is read in Brasília (22h of the 13th UTC-3 is still the 13th)", () => {
    // 01:00 UTC of the 14th = 22:00 of the 13th in Brasília: handover on the 13th is not "before".
    assert.equal(
      handoverWarning({
        status: "ACTIVE",
        handoverAt: day("2026-11-13"),
        signedAt: new Date("2026-11-14T01:00:00.000Z"),
      }),
      null,
    );
  });
  it("never on a retroactive rental (its contract is an attached PDF)", () => {
    assert.equal(
      handoverWarning({ status: "ACTIVE", source: "MANUAL", handoverAt: day("2026-08-01"), signedAt: null }),
      null,
    );
  });
  it("disappears when the rental is over", () => {
    assert.equal(
      handoverWarning({ status: "RETURNED", handoverAt: day("2026-11-12"), signedAt: null }),
      null,
    );
  });
});
