/**
 * Splitting a charge into N installments — OUR own parcelamento, emitted as N
 * independent charges (one Payment each), NOT Asaas native installments.
 *
 * Why not Asaas native: its installment feature is MONTHLY-only and uniform
 * (installmentValue × installmentCount, evenly spaced by month). It can't do
 * weekly/biweekly, and it groups the parcels under one `installment` id, which
 * would fight our per-parcel delinquency tracking. Generating independent
 * charges gives free periodicity + per-parcel due dates, fine/interest and
 * status — same approach as the caução WEEKLY plan (`caution-plan.ts`).
 */

export const INSTALLMENT_PERIODICITIES = [
  "WEEKLY",
  "BIWEEKLY",
  "MONTHLY",
] as const;

export type InstallmentPeriodicity = (typeof INSTALLMENT_PERIODICITIES)[number];

export interface InstallmentPlanItem {
  label: string; // "Parcela 1/13"
  amount: number; // BRL
  dueDate: string; // yyyy-mm-dd (UTC calendar date)
}

function isoDate(d: Date): string {
  return new Date(d).toISOString().slice(0, 10);
}

/**
 * Advance a UTC date by one period. MONTHLY keeps the day-of-month, clamping to
 * the month's last day when it would overflow (e.g. Jan 31 → Feb 28).
 */
function stepDate(from: Date, periodicity: InstallmentPeriodicity): Date {
  const d = new Date(from);
  if (periodicity === "WEEKLY") {
    d.setUTCDate(d.getUTCDate() + 7);
  } else if (periodicity === "BIWEEKLY") {
    d.setUTCDate(d.getUTCDate() + 14);
  } else {
    const day = d.getUTCDate();
    d.setUTCDate(1); // avoid rollover while bumping the month
    d.setUTCMonth(d.getUTCMonth() + 1);
    const lastDay = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate();
    d.setUTCDate(Math.min(day, lastDay));
  }
  return d;
}

/**
 * Split `total` into `count` installments spaced by `periodicity`, starting on
 * `firstDueDate`. The last parcel absorbs any rounding remainder so the parcels
 * sum back to `total` exactly (mirrors the caução WEEKLY logic). Returns [] for
 * an invalid input (non-positive total, or an unparseable first due date).
 */
export function planInstallments(input: {
  total: number;
  count: number;
  periodicity: InstallmentPeriodicity;
  firstDueDate: string; // yyyy-mm-dd
}): InstallmentPlanItem[] {
  const count = Math.max(1, Math.floor(input.count));
  const total = Math.round(input.total * 100) / 100;
  if (!(total > 0)) return [];

  let due = new Date(`${input.firstDueDate}T00:00:00.000Z`);
  if (Number.isNaN(due.getTime())) return [];

  const base = Math.floor((total / count) * 100) / 100;
  const items: InstallmentPlanItem[] = [];
  let remaining = total;
  for (let i = 0; i < count; i++) {
    const amount = i === count - 1 ? Math.round(remaining * 100) / 100 : base;
    remaining = Math.round((remaining - amount) * 100) / 100;
    items.push({
      label: `Parcela ${i + 1}/${count}`,
      amount,
      dueDate: isoDate(due),
    });
    due = stepDate(due, input.periodicity);
  }
  return items;
}
