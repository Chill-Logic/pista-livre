import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isVisibleDay, visibleSpan, type PartnerWindow } from "./partner-visibility";

const windows: PartnerWindow[] = [
  { vehicleId: "m1", from: "2026-10-01", to: null },
  { vehicleId: "m2", from: "2026-08-01", to: "2026-09-30" },
];

describe("partner visibility", () => {
  it("a rental that was already running shows only from when the motorcycle joined", () => {
    assert.deepEqual(visibleSpan(windows, "m1", "2026-09-15", null), { from: "2026-10-01", to: null });
  });

  it("a rental entirely before the motorcycle joined is not the partner's", () => {
    assert.equal(visibleSpan(windows, "m1", "2026-08-01", "2026-09-20"), null);
  });

  it("after the motorcycle left, the history stays up to the day it left", () => {
    assert.deepEqual(visibleSpan(windows, "m2", "2026-09-01", null), { from: "2026-09-01", to: "2026-09-30" });
    assert.equal(visibleSpan(windows, "m2", "2026-10-05", null), null);
  });

  it("another motorcycle (the same customer elsewhere) is never visible", () => {
    assert.equal(visibleSpan(windows, "m3", "2026-10-01", null), null);
    assert.equal(isVisibleDay(windows, "m3", "2026-10-10"), false);
  });

  it("a charge is visible only when its day falls inside the window", () => {
    assert.equal(isVisibleDay(windows, "m1", "2026-09-30"), false);
    assert.equal(isVisibleDay(windows, "m1", "2026-10-01"), true);
    assert.equal(isVisibleDay(windows, "m2", "2026-09-30"), true);
    assert.equal(isVisibleDay(windows, "m2", "2026-10-01"), false);
  });

  it("a motorcycle that left and came back: both windows count", () => {
    const back: PartnerWindow[] = [
      { vehicleId: "m1", from: "2026-01-01", to: "2026-03-31" },
      { vehicleId: "m1", from: "2026-06-01", to: null },
    ];
    assert.equal(isVisibleDay(back, "m1", "2026-04-15"), false);
    assert.deepEqual(visibleSpan(back, "m1", "2026-02-01", null), { from: "2026-02-01", to: null });
  });
});
