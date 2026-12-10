import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COUNTS_IN_METRICS, OUT_OF_METRICS, REAL_CUSTOMER } from "./metrics-scope";
import { countsInMetrics, isRealCustomer, type CustomerMetricFlags } from "@/core/customers/counts-in-metrics";

const ALL: CustomerMetricFlags[] = [
  { isTest: false, excludeFromMetrics: false },
  { isTest: false, excludeFromMetrics: true },
  { isTest: true, excludeFromMetrics: false },
  { isTest: true, excludeFromMetrics: true },
];

/** Evaluates the tiny subset of Prisma's where used by metrics-scope. */
function matches(where: Record<string, unknown>, c: CustomerMetricFlags): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Record<string, unknown>[]).some((w) => matches(w, c));
    return c[key as keyof CustomerMetricFlags] === value;
  });
}

describe("counts in metrics", () => {
  it("a real customer out of the metrics still has real money", () => {
    const c = { isTest: false, excludeFromMetrics: true };
    assert.equal(isRealCustomer(c), true);
    assert.equal(countsInMetrics(c), false);
  });

  it("a test customer counts nowhere", () => {
    for (const excludeFromMetrics of [false, true]) {
      const c = { isTest: true, excludeFromMetrics };
      assert.equal(isRealCustomer(c), false);
      assert.equal(countsInMetrics(c), false);
    }
  });

  it("only the plain customer counts in the metrics", () => {
    assert.deepEqual(ALL.filter(countsInMetrics), [ALL[0]]);
  });

  it("the Prisma where inputs agree with the pure rule", () => {
    for (const c of ALL) {
      assert.equal(matches(REAL_CUSTOMER, c), isRealCustomer(c));
      assert.equal(matches(COUNTS_IN_METRICS, c), countsInMetrics(c));
      assert.equal(matches(OUT_OF_METRICS, c), !countsInMetrics(c));
    }
  });
});
