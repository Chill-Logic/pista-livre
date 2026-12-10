import { todayCalendarInBrasilia } from "../shared/date";
import { accruedSurcharge, type Payment } from "./payment.entity";

const CENT = 0.005;
const round2 = (n: number) => Math.round(n * 100) / 100;
const isSettled = (p: Pick<Payment, "status">) => p.status === "RECEIVED" || p.status === "CONFIRMED";
const isOpen = (p: Pick<Payment, "status">) => p.status === "PENDING" || p.status === "OVERDUE";

/** A charge whose late fee is above the house rule, and what to do about it. */
export type FineReview =
  /**
   * Still open: lower its fee to the rule before it is paid — only while not
   * due yet (Asaas refuses to change an overdue charge). Overdue: nothing to do
   * now at Asaas, but the fee difference (`excess`, principal × (fee − rule))
   * can already go as a discount on the next rent charge — the interest is
   * the same at both fees, so that is exactly what a late payment would pay
   * above the rule.
   */
  | { kind: "open"; finePercent: number; ruleFinePercent: number; overdue: boolean; excess: number }
  /**
   * Paid late with the higher fee: how much of the surcharge passed what the
   * rule allows (fine at the rule + the same interest, by the days actually
   * late) — that excess is what goes back as a discount.
   */
  | {
      kind: "paid";
      finePercent: number;
      ruleFinePercent: number;
      /** Surcharge paid (paid − principal). */
      charged: number;
      /** What the rule would have charged for the same delay. */
      allowed: number;
      /** charged − allowed: the discount to give. */
      excess: number;
    };

/**
 * Does this charge carry a late fee above the rule? Pure, so the numbers are
 * tested (the Rafael case: R$ 1.600 paid one day late with 10% = R$ 160,53 of
 * surcharge; at 2% it would be R$ 32,53; R$ 128,00 goes back).
 * Null = nothing to review (fee within the rule, surcharge-free, paid on time,
 * deleted/refunded…).
 */
export function fineReview(
  p: Payment,
  ruleFinePercent: number,
  /** Today, calendar day in Brasília (midnight UTC). */
  today: Date = todayCalendarInBrasilia(),
): FineReview | null {
  const fine = p.finePercent;
  if (fine == null || fine <= ruleFinePercent + CENT) return null;
  if (isOpen(p)) {
    const overdue = p.status === "OVERDUE" || (!!p.dueDate && new Date(p.dueDate).getTime() < today.getTime());
    const excess = round2((p.amount * (fine - ruleFinePercent)) / 100);
    return { kind: "open", finePercent: fine, ruleFinePercent, overdue, excess };
  }
  if (!isSettled(p) || p.paidValue == null || !p.paidAt) return null;
  const charged = round2(p.paidValue - p.amount);
  if (charged <= CENT) return null;
  // paidAt is a calendar day saved at midnight UTC (21h of the day before in
  // Brasília): read its UTC day and feed accruedSurcharge that day at noon.
  const paid = new Date(p.paidAt);
  const paidDay = new Date(Date.UTC(paid.getUTCFullYear(), paid.getUTCMonth(), paid.getUTCDate(), 15));
  const allowed = accruedSurcharge(p.amount, p.dueDate, ruleFinePercent, p.interestPercent ?? 0, paidDay);
  const excess = round2(charged - allowed);
  if (excess <= CENT) return null;
  return { kind: "paid", finePercent: fine, ruleFinePercent, charged, allowed, excess };
}

/** "Ajuste da multa de 05/11 (2%)" — the discount's reason, on the charge and the statement. */
export function fineAdjustmentReason(p: Pick<Payment, "dueDate">, ruleFinePercent: number): string {
  const due = p.dueDate ? new Date(p.dueDate) : null;
  const day = due
    ? `${String(due.getUTCDate()).padStart(2, "0")}/${String(due.getUTCMonth() + 1).padStart(2, "0")}`
    : "";
  return `Ajuste da multa${day ? ` de ${day}` : ""} (${String(ruleFinePercent).replace(".", ",")}%)`;
}

/**
 * What a row can still give back NOW as a discount on the next rent charge:
 * nothing once a discount exists for it; a paid one, its excess; an open one,
 * its excess only once overdue (before that, the fee itself is lowered at
 * Asaas — "Ajustar a multa"). The card and the "Dar todos" sum read this, so
 * the front never redoes the rule.
 */
export function givableAmount(review: FineReview, hasDiscount: boolean): number {
  if (hasDiscount) return 0;
  if (review.kind === "paid") return review.excess;
  return review.overdue ? review.excess : 0;
}

/** Sum of what can be given back (cents rounded). */
export function totalGivable(items: { givable: number }[]): number {
  return round2(items.reduce((s, i) => s + i.givable, 0));
}
