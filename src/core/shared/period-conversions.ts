import type { RatePeriod } from "../vehicles/vehicle.entity";

/**
 * Every day/week/month conversion of the system, in ONE place, by name. There
 * are TWO conventions on purpose (owner's decision, kept as is — see
 * docs/memory "weeks per month"):
 *
 * - CONTRACT (calendar): a month is 52/12 ≈ 4.33 weeks. What the rental's
 *   value timeline, the debt share and the partner contracts/simulation use —
 *   it is what a weekly customer actually pays in a year, spread by month.
 * - PROJECTION (conservative): a month is 4 weeks. The Projections screen and
 *   the rent reference that feeds it under-count on purpose.
 *
 * Never mix them; never change a number here without the owner.
 */

/** Calendar convention: weeks in a month (52/12 ≈ 4.33). */
export const CONTRACT_WEEKS_PER_MONTH = 52 / 12;

/** Conservative convention of the Projections: a month is 4 weeks. */
export const PROJECTION_WEEKS_PER_MONTH = 4;

/** Daily rent: days charged in a month (Sunday doesn't charge — house rule). */
export const DAILY_CHARGED_DAYS_PER_MONTH = 26;

/** Weeks in one period of each periodicity (contract convention). */
export const CONTRACT_WEEKS_PER_PERIOD: Record<RatePeriod, number> = {
  DAILY: 1 / 7,
  WEEKLY: 1,
  MONTHLY: CONTRACT_WEEKS_PER_MONTH,
  YEARLY: 52,
};

/**
 * Rent periods in a month (partner simulation): a week is 52/12 of a month; a
 * day counts DAILY_CHARGED_DAYS_PER_MONTH (Sunday off).
 */
export const CONTRACT_PERIODS_PER_MONTH: Record<RatePeriod, number> = {
  DAILY: DAILY_CHARGED_DAYS_PER_MONTH,
  WEEKLY: CONTRACT_WEEKS_PER_MONTH,
  MONTHLY: 1,
  YEARLY: 1 / 12,
};

/**
 * A rental's price per WEEK in the Projections convention (month = 4 weeks;
 * a daily rent is 7 days a week here).
 */
export function toProjectionWeeklyRate(rate: number, period: RatePeriod): number {
  switch (period) {
    case "DAILY":
      return rate * 7;
    case "WEEKLY":
      return rate;
    case "MONTHLY":
      return rate / PROJECTION_WEEKS_PER_MONTH;
    case "YEARLY":
      return rate / 12 / PROJECTION_WEEKS_PER_MONTH;
  }
}
