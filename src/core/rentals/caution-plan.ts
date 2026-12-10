import { dueDayFor } from "../shared/business-day";
import type { Rental } from "./rental.entity";

export interface CautionChargePlanItem {
  label: string;
  amount: number;
  /** A data do plano (yyyy-mm-dd) — a "vigência" da parcela, como o contrato diz. */
  dueDate: string;
  /**
   * Quando a cobrança VENCE: a data do plano ou, se ela cair em domingo ou
   * feriado nacional, o próximo dia útil — a mesma regra do aluguel (dono,
   * 2026-11-16). A data do plano vai junto como "referente a".
   */
  chargeDueDate: string;
}

/** Onde vence uma parcela marcada para `planDate` (yyyy-mm-dd). */
export function cautionChargeDue(planDate: string): string {
  return dueDayFor(new Date(`${planDate.slice(0, 10)}T00:00:00Z`)).toISOString().slice(0, 10);
}

const withChargeDue = (item: Omit<CautionChargePlanItem, "chargeDueDate">): CautionChargePlanItem => ({
  ...item,
  chargeDueDate: cautionChargeDue(item.dueDate),
});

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
    return (cautionInstallments ?? []).map((it) =>
      withChargeDue({ label: it.label, amount: it.amount, dueDate: it.dueDate }),
    );
  }

  if (cautionType === "FIXED") {
    if (!cautionTotal) return [];
    return [
      withChargeDue({ label: "Caução", amount: cautionTotal, dueDate: isoDate(rental.startDate) }),
    ];
  }

  if (cautionType === "WEEKLY") {
    const parcela = cautionInstallmentValue ?? 0;
    const total = cautionTotal ?? 0;
    if (parcela <= 0 || total <= 0) return [];

    const count = Math.max(1, Math.round(total / parcela));
    const weekday = cautionWeekday ?? new Date(rental.startDate).getUTCDay();
    let due = onOrAfterWeekday(rental.startDate, weekday);

    const items: Omit<CautionChargePlanItem, "chargeDueDate">[] = [];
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
    return items.map(withChargeDue);
  }

  return [];
}

/**
 * The parcels the automation emits NOW: not charged yet and due (the day the
 * charge falls due, after the business-day push) from today up to
 * `lookaheadDays` ahead. Overdue and never charged stays with the team — the
 * automation never emits in the past (same rule as the rent).
 */
/** Caução on automatic: parcels go out this many days before they are due. */
export const CAUTION_LOOKAHEAD_DAYS = 3;

/**
 * When the automatic caução emits a parcel (yyyy-mm-dd): `CAUTION_LOOKAHEAD_DAYS`
 * before the day it falls due, or today if that is already past (the next
 * hourly run). null = the automation will not emit it — already charged, or
 * already past due (those are emitted by "Emitir cobrança", never by the job).
 * The same window `cautionParcelsToEmit` uses, so the screen says what the job does.
 */
export function cautionEmitOn(
  item: Pick<CautionChargePlanItem, "dueDate"> & { chargeDueDate?: string },
  emitted: boolean,
  today: string,
): string | null {
  const due = item.chargeDueDate ?? item.dueDate;
  if (emitted || due < today) return null;
  const from = new Date(`${due}T00:00:00.000Z`);
  from.setUTCDate(from.getUTCDate() - CAUTION_LOOKAHEAD_DAYS);
  const day = from.toISOString().slice(0, 10);
  return day > today ? day : today;
}

export function cautionParcelsToEmit<
  T extends Pick<CautionChargePlanItem, "dueDate"> & { chargeDueDate?: string },
>(
  items: readonly T[],
  emitted: readonly boolean[],
  today: string,
  lookaheadDays: number,
): T[] {
  const limit = new Date(`${today}T00:00:00.000Z`);
  limit.setUTCDate(limit.getUTCDate() + lookaheadDays);
  const until = limit.toISOString().slice(0, 10);
  return items.filter((item, i) => {
    const due = item.chargeDueDate ?? item.dueDate;
    return !emitted[i] && due >= today && due <= until;
  });
}

/** A caução charge already on the rental (what matters to match it to the plan). */
export interface ExistingCautionCharge {
  amount: number;
  /**
   * The plan date the charge pays: its "referente a" when it has one (a parcel
   * pushed off a holiday), else its due date — yyyy-mm-dd.
   */
  dueDate: string;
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
  return matchedCharges(items, charges).map((charge) => charge !== null);
}

/** Same matching, returning the charge each row got (null = not charged). */
function matchedCharges(
  items: readonly Pick<CautionChargePlanItem, "amount" | "dueDate">[],
  charges: readonly ExistingCautionCharge[],
): (ExistingCautionCharge | null)[] {
  const live = charges.filter((c) => c.status !== "REFUNDED" && c.status !== "FAILED");
  const used = new Set<number>();
  const out: (ExistingCautionCharge | null)[] = items.map(() => null);
  const take = (i: number, test: (c: ExistingCautionCharge) => boolean) => {
    const j = live.findIndex((c, k) => !used.has(k) && test(c));
    if (j < 0) return;
    used.add(j);
    out[i] = live[j];
  };
  items.forEach((item, i) => take(i, (c) => c.dueDate === item.dueDate));
  const cents = (v: number) => Math.round(v * 100);
  items.forEach((item, i) => {
    if (!out[i]) take(i, (c) => cents(c.amount) === cents(item.amount));
  });
  return out;
}

/**
 * The label each caução row goes out with — the head of the charge
 * description ("CAUÇÃO — PARCELA 2/4"), never the free text typed in the
 * rental (which read "Caução + Parcela Semanal" on every row). Numbered in due
 * date order. The entry (first row, labelled "entrada" or with an amount
 * different from the next) is "Entrada" when already PAID, and the parcels
 * count without it; not paid, it counts as a parcel (owner, 2026-11-15):
 * "Parcela 1/5 (entrada)". A single charge has no label.
 */
export function cautionChargeLabels(
  items: readonly Pick<CautionChargePlanItem, "amount" | "dueDate" | "label">[],
  charges: readonly ExistingCautionCharge[],
): (string | null)[] {
  if (items.length <= 1) return items.map(() => null);
  const order = items.map((_, i) => i).sort((a, b) => items[a].dueDate.localeCompare(items[b].dueDate));
  const first = order[0];
  const cents = (v: number) => Math.round(v * 100);
  const isEntry =
    /entrada/i.test(items[first].label ?? "") ||
    cents(items[first].amount) !== cents(items[order[1]].amount);
  const matched = matchedCharges(items, charges);
  const entryPaid =
    isEntry && (matched[first]?.status === "RECEIVED" || matched[first]?.status === "CONFIRMED");
  const labels: (string | null)[] = items.map(() => null);
  if (entryPaid) {
    labels[first] = "Entrada";
    const rest = order.slice(1);
    rest.forEach((index, k) => (labels[index] = `Parcela ${k + 1}/${rest.length}`));
  } else {
    order.forEach((index, k) => {
      labels[index] = `Parcela ${k + 1}/${order.length}${isEntry && k === 0 ? " (entrada)" : ""}`;
    });
  }
  return labels;
}
