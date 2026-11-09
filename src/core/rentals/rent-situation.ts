import type { RatePeriod } from "../vehicles/vehicle.entity";
import type { RentStatement, StatementCycle } from "./rent-statement";

const DAY_MS = 86_400_000;
const toCents = (n: number) => Math.round(n * 100);

/**
 * How the cycle that contains today stands:
 * - PAID / PARTIAL / OPEN: already due (daily: due today) and paid, in part or not;
 * - UPCOMING: the cycle in progress, not due yet (post-paid week in the middle);
 * - WAIVED: today was waived;
 * - NONE: no cycle covers today (a day that doesn't charge, or the rental ended).
 */
export type TodayCycleState = "PAID" | "PARTIAL" | "OPEN" | "UPCOMING" | "WAIVED" | "NONE";

export interface RentSituation {
  todayCycle: {
    state: TodayCycleState;
    start: Date | null;
    end: Date | null;
    due: Date | null;
    period: RatePeriod | null;
    amount: number;
    paid: number;
    missing: number;
  };
  /** Last real payment (not a house discount) that went into the rent. */
  lastPayment: { at: Date; amount: number } | null;
  /** Days since the due date of the oldest cycle still unpaid that was due BEFORE today (0 = on time). */
  daysLate: number;
  /** Oldest unpaid due date before today (null = on time). */
  lateSince: Date | null;
  /** How many due-before-today cycles are still unpaid (in part or in full). */
  lateCycles: number;
  /** Σ missing of the cycles due BEFORE today (today's daily is not late yet). */
  overdueAmount: number;
  /** The statement's balance: every due cycle, today's included. */
  balance: number;
  credit: number;
  /** Due date of the cycle in progress (null when there's none, e.g. daily). */
  nextDue: Date | null;
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const unpaid = (c: StatementCycle) => c.state === "OPEN" || c.state === "PARTIAL";

/**
 * "Did they pay today's?" and "how many days late?" over the rent statement
 * (the same day ledger as the reconciliation and the customer's statement —
 * waivers, days off, discounts, weekly/monthly cycles, pre/post-paid). Pure;
 * `today` = Brasília calendar date (midnight UTC).
 */
export function rentSituation(statement: RentStatement, today: Date): RentSituation {
  const todayKey = dayKey(today);
  const cycle = statement.cycles.find((c) => dayKey(c.start) <= todayKey && todayKey <= dayKey(c.end)) ?? null;

  const late = statement.cycles
    .filter((c) => unpaid(c) && dayKey(c.due) < todayKey)
    .sort((a, b) => a.due.getTime() - b.due.getTime());
  const lateSince = late[0]?.due ?? null;
  const daysLate = lateSince ? Math.round((Date.parse(todayKey) - Date.parse(dayKey(lateSince))) / DAY_MS) : 0;

  const last = [...statement.payments]
    .filter((p) => p.kind === "payment")
    .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime())
    .at(-1);

  return {
    todayCycle: cycle
      ? {
          state: cycle.state,
          start: cycle.start,
          end: cycle.end,
          due: cycle.due,
          period: cycle.period,
          amount: cycle.amount,
          paid: cycle.paid,
          missing: cycle.missing,
        }
      : { state: "NONE", start: null, end: null, due: null, period: null, amount: 0, paid: 0, missing: 0 },
    lastPayment: last ? { at: last.paidAt, amount: last.amount } : null,
    daysLate,
    lateSince,
    lateCycles: late.length,
    overdueAmount: late.reduce((s, c) => s + toCents(c.missing), 0) / 100,
    balance: statement.balance,
    credit: statement.credit,
    nextDue: statement.current?.due ?? null,
  };
}
