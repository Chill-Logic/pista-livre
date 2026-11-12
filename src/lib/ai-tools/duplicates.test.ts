import assert from "node:assert/strict";
import { test } from "node:test";
import { SIMILAR_WINDOW_DAYS, sameDebt, similarMaintenance } from "./duplicates";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const m = (date: string, cost: number | null, services: string[]) => ({ performedAt: d(date), cost, services });

test("same day and same cost is the same maintenance", () => {
  assert.equal(similarMaintenance(m("2026-07-22", 45, ["FLUIDS"]), m("2026-07-22", 45, ["BRAKES"])), "exact");
});

test("a few days apart with the same cost or service is only similar", () => {
  assert.equal(similarMaintenance(m("2026-08-12", 46, ["FLUIDS"]), m("2026-08-13", 46, ["FLUIDS"])), "similar");
  assert.equal(similarMaintenance(m("2026-08-12", 50, ["FLUIDS"]), m("2026-08-14", 46, ["FLUIDS"])), "similar");
  assert.equal(similarMaintenance(m("2026-08-12", 46, ["PARTS"]), m("2026-08-14", 46, ["FLUIDS"])), "similar");
});

test("same day, different cost and service is another maintenance", () => {
  // Ruan, 22/07: the oil (R$ 45) and the brake pad (R$ 35) are two records.
  assert.equal(similarMaintenance(m("2026-07-22", 35, ["BRAKES"]), m("2026-07-22", 45, ["FLUIDS"])), null);
});

test("outside the window nothing matches", () => {
  const far = new Date(d("2026-08-01").getTime() + (SIMILAR_WINDOW_DAYS + 1) * 86_400_000).toISOString().slice(0, 10);
  assert.equal(similarMaintenance(m("2026-08-01", 46, ["FLUIDS"]), m(far, 46, ["FLUIDS"])), null);
});

test("without a cost, same day is similar (never exact)", () => {
  assert.equal(similarMaintenance(m("2026-06-20", null, ["FLUIDS"]), m("2026-06-20", null, ["FLUIDS"])), "similar");
});

test("a debt is the same when origin, amount and day match", () => {
  const fine = { origin: "TRAFFIC_FINE", amount: 130.16, incurredAt: d("2026-06-08") };
  assert.equal(sameDebt(fine, { ...fine }), true);
  assert.equal(sameDebt(fine, { ...fine, amount: 130.17 }), false);
  assert.equal(sameDebt(fine, { ...fine, origin: "OTHER" }), false);
  assert.equal(sameDebt(fine, { ...fine, incurredAt: d("2026-06-09") }), false);
});
