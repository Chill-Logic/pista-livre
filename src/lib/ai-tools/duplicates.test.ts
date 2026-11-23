import assert from "node:assert/strict";
import { test } from "node:test";
import { SIMILAR_WINDOW_DAYS, sameDebt, similarExpense, similarMaintenance } from "./duplicates";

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

const e = (date: string, amount: number) => ({ paidAt: d(date), amount });

test("expense: same vehicle, day and amount is the same expense", () => {
  // The insurance inspection of the VCN0E81: R$ 100 by pix on 23/11.
  assert.equal(similarExpense(e("2026-11-23", 100), e("2026-11-23", 100)), "exact");
});

test("expense: same amount a few days apart is only similar; another amount is another expense", () => {
  assert.equal(similarExpense(e("2026-11-23", 100), e("2026-11-21", 100)), "similar");
  assert.equal(similarExpense(e("2026-11-23", 100), e("2026-11-23", 80)), null);
  assert.equal(similarExpense(e("2026-11-23", 100), e("2026-11-10", 100)), null);
});
