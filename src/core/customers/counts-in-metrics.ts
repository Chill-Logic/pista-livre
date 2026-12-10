/**
 * Which customers count — the single rule behind every metric and every money
 * total that has to leave some customers out. Two flags, two meanings:
 *
 *  - `isTest`: the record is not a real customer (created to try the system, in
 *    Asaas or here). Nothing about it is real: no money, no metric.
 *  - `excludeFromMetrics`: a REAL customer whose charges must not shape the
 *    indicators (delinquency, results, analyses) — e.g. a case that would
 *    distort the rate. The money he paid is still real.
 *
 * Hence two predicates, never one:
 *
 *  - `isRealCustomer` — real money: partner payout (the rent a customer really
 *    paid is the partner's revenue even if that customer is out of the
 *    indicators), pix reconciliation, customer lookups.
 *  - `countsInMetrics` — indicators: delinquency, "A receber", financial summary
 *    and results by customer, maintenance analysis.
 *
 * The Prisma `where` twins live in `infra/db/metrics-scope.ts`; keep both in
 * step (the test pins them together).
 *
 * Idea for later (not done, needs a migration): the two booleans allow a
 * meaningless pair (test AND excluded). A single enum — REAL | OUT_OF_METRICS |
 * TEST — would make the states explicit.
 */
export interface CustomerMetricFlags {
  isTest: boolean;
  excludeFromMetrics: boolean;
}

/** Not a test record: money from/to this customer is real. */
export function isRealCustomer(c: Pick<CustomerMetricFlags, "isTest">): boolean {
  return !c.isTest;
}

/** Counts in the indicators (delinquency, results, analyses). */
export function countsInMetrics(c: CustomerMetricFlags): boolean {
  return isRealCustomer(c) && !c.excludeFromMetrics;
}
