import type { Prisma } from "@prisma/client";

/**
 * Prisma `where` twins of `core/customers/counts-in-metrics.ts` — read the
 * meaning of each predicate there. Use these instead of spelling the flags out,
 * so "who counts" is decided in one place.
 */

/** `isRealCustomer`: real money (partner payout, reconciliation, lookups). */
export const REAL_CUSTOMER = { isTest: false } satisfies Prisma.CustomerWhereInput;

/** `countsInMetrics`: indicators (delinquency, results, analyses). */
export const COUNTS_IN_METRICS = {
  isTest: false,
  excludeFromMetrics: false,
} satisfies Prisma.CustomerWhereInput;

/** The complement of `COUNTS_IN_METRICS` (test OR excluded). */
export const OUT_OF_METRICS = {
  OR: [{ isTest: true }, { excludeFromMetrics: true }],
} satisfies Prisma.CustomerWhereInput;
