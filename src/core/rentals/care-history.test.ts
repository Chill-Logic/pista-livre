import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { oilSummary } from "./care-history";

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const m = (id: string, day: string, mileage: number | null, services = ["FLUIDS"], byCustomer = true) => ({
  id,
  performedAt: d(day),
  mileage,
  services,
  performedByCustomerId: byCustomer ? "cus" : null,
});

describe("oilSummary", () => {
  it("orders oldest first and measures the gap between changes", () => {
    const s = oilSummary([m("b", "2026-12-20", 11_900), m("a", "2026-12-10", 11_000)], []);
    assert.deepEqual(s.changes.map((c) => c.id), ["a", "b"]);
    assert.equal(s.changes[0].kmSincePrevious, null);
    assert.equal(s.changes[1].kmSincePrevious, 900);
    assert.equal(s.changes[1].daysSincePrevious, 10);
    assert.equal(s.changes[1].late, false);
  });

  it("flags a gap above 1.000 km", () => {
    const s = oilSummary([m("a", "2026-12-10", 11_000), m("b", "2026-12-25", 12_400)], []);
    assert.equal(s.changes[1].late, true);
    assert.equal(s.lateCount, 1);
  });

  it("ignores maintenances that are not oil changes, but uses their km", () => {
    const s = oilSummary(
      [m("a", "2026-12-10", 11_000), m("rev", "2026-12-30", 12_300, ["BRAKES"], false)],
      [],
    );
    assert.equal(s.changes.length, 1);
    assert.equal(s.lastKnownMileage, 12_300);
    assert.equal(s.kmSinceLastChange, 1_300);
    assert.equal(s.overdue, true);
  });

  it("uses the highest km reading (inspection, request) since the last change", () => {
    const s = oilSummary([m("a", "2026-12-10", 11_000)], [
      { mileage: 11_500, at: d("2026-12-15") },
      { mileage: null, at: d("2026-12-16") },
    ]);
    assert.equal(s.kmSinceLastChange, 500);
    assert.equal(s.overdue, false);
  });

  it("without changes there is nothing to measure", () => {
    const s = oilSummary([], [{ mileage: 9_000, at: d("2026-12-05") }]);
    assert.deepEqual(s.changes, []);
    assert.equal(s.kmSinceLastChange, null);
    assert.equal(s.overdue, false);
    assert.equal(s.lastKnownMileage, 9_000);
  });
});
