import type { Rental } from "./rental.entity";

export interface CautionChargePlanItem {
  label: string;
  amount: number;
  dueDate: string; // ISO date (yyyy-mm-dd), UTC calendar date
}

function isoDate(d: Date): string {
  return new Date(d).toISOString().slice(0, 10);
}

/** First date on/after `from` that falls on `weekday` (0=Sun..6=Sat), in UTC. */
function onOrAfterWeekday(from: Date, weekday: number): Date {
  const d = new Date(from);
  const diff = (weekday - d.getUTCDay() + 7) % 7;
  d.setUTCDate(d.getUTCDate() + diff);
  return d;
}

/**
 * The caução charges implied by a rental's contract configuration:
 * - FIXED: one charge of `cautionTotal`, due on the start date.
 * - WEEKLY: `cautionTotal / cautionInstallmentValue` weekly charges on
 *   `cautionWeekday`, starting from the rental start (last absorbs any remainder).
 * - INSTALLMENTS: the explicit entrada + saldos lines (label/amount/dueDate).
 * Returns [] when caução isn't configured.
 */
export function planCautionCharges(rental: Rental): CautionChargePlanItem[] {
  const {
    cautionType,
    cautionTotal,
    cautionInstallmentValue,
    cautionWeekday,
    cautionInstallments,
  } = rental;

  if (cautionType === "INSTALLMENTS") {
    return (cautionInstallments ?? []).map((it) => ({
      label: it.label,
      amount: it.amount,
      dueDate: it.dueDate,
    }));
  }

  if (cautionType === "FIXED") {
    if (!cautionTotal) return [];
    return [
      { label: "Caução", amount: cautionTotal, dueDate: isoDate(rental.startDate) },
    ];
  }

  if (cautionType === "WEEKLY") {
    const parcela = cautionInstallmentValue ?? 0;
    const total = cautionTotal ?? 0;
    if (parcela <= 0 || total <= 0) return [];

    const count = Math.max(1, Math.round(total / parcela));
    const weekday = cautionWeekday ?? new Date(rental.startDate).getUTCDay();
    let due = onOrAfterWeekday(rental.startDate, weekday);

    const items: CautionChargePlanItem[] = [];
    let remaining = total;
    for (let i = 0; i < count; i++) {
      const amount =
        i === count - 1 ? Math.round(remaining * 100) / 100 : parcela;
      remaining = Math.round((remaining - amount) * 100) / 100;
      items.push({
        label: `Parcela ${i + 1}/${count}`,
        amount,
        dueDate: isoDate(due),
      });
      due = new Date(due);
      due.setUTCDate(due.getUTCDate() + 7);
    }
    return items;
  }

  return [];
}

/** A caução charge already on the rental (what matters to match it to the plan). */
export interface ExistingCautionCharge {
  amount: number;
  dueDate: string; // yyyy-mm-dd
  /** REFUNDED/FAILED do not count: the parcel is still to be charged. */
  status: string;
}

/**
 * Which plan rows are already charged. A charge often goes out on another day
 * than the plan says (the deposit planned for the start and charged weeks
 * later), so matching only by date would offer to charge it again. Two passes,
 * each charge used once: 1) same due date (any amount); 2) what is left, by the
 * same amount, earliest row first.
 */
export function matchCautionCharges(
  items: readonly Pick<CautionChargePlanItem, "amount" | "dueDate">[],
  charges: readonly ExistingCautionCharge[],
): boolean[] {
  const live = charges.filter((c) => c.status !== "REFUNDED" && c.status !== "FAILED");
  const used = new Set<number>();
  const emitted = items.map(() => false);
  const take = (i: number, test: (c: ExistingCautionCharge) => boolean) => {
    const j = live.findIndex((c, k) => !used.has(k) && test(c));
    if (j < 0) return;
    used.add(j);
    emitted[i] = true;
  };
  items.forEach((item, i) => take(i, (c) => c.dueDate === item.dueDate));
  const cents = (v: number) => Math.round(v * 100);
  items.forEach((item, i) => {
    if (!emitted[i]) take(i, (c) => cents(c.amount) === cents(item.amount));
  });
  return emitted;
}
