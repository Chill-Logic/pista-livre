import { type CalendarParts, calendarPartsInBrasilia } from "../shared/date";

/**
 * "Is this charge late?" — ONE rule for the whole system (it was rewritten in
 * ~20 places, each a bit different). The status OVERDUE only exists for
 * charges the Asaas flipped (a manual charge never gets it, and the Asaas
 * flips a while after midnight), so a PENDING charge whose due day is BEFORE
 * today (in Brasília) is late too. The due day itself is still on time.
 */

/** A calendar day (year, month 1–12, day). */
export type CalendarDate = CalendarParts;

/** Statuses of a charge that still waits for money. */
export const OPEN_PAYMENT_STATUSES = ["PENDING", "OVERDUE"] as const;

export function isPaymentOpen(p: { status: string }): boolean {
  return (OPEN_PAYMENT_STATUSES as readonly string[]).includes(p.status);
}

/** yyyymmdd as a number, to compare calendar days. */
const dayNumber = (d: CalendarParts) => d.year * 10_000 + d.month * 100 + d.day;

/**
 * Today as a calendar day: a `Date` is an INSTANT (e.g. `new Date()`), read in
 * Brasília; a `CalendarDate` is taken as is.
 */
export function todayOf(today: CalendarDate | Date): CalendarDate {
  return today instanceof Date ? calendarPartsInBrasilia(today) : today;
}

/** A stored calendar date (midnight UTC, like `dueDate`) as its day. */
export function calendarDateOf(stored: Date): CalendarDate {
  return { year: stored.getUTCFullYear(), month: stored.getUTCMonth() + 1, day: stored.getUTCDate() };
}

/** The same day as a stored calendar date (midnight UTC), for database filters. */
export function calendarDateToStored(d: CalendarDate): Date {
  return new Date(Date.UTC(d.year, d.month - 1, d.day));
}

export function isPaymentOverdue(
  p: { status: string; dueDate: Date | string | null },
  today: CalendarDate | Date,
): boolean {
  if (p.status === "OVERDUE") return true;
  if (p.status !== "PENDING" || !p.dueDate) return false;
  return dayNumber(calendarDateOf(new Date(p.dueDate))) < dayNumber(todayOf(today));
}

/** `isPaymentOverdue` for a charge whose due date may be missing (an OVERDUE one still counts). */
export function isChargeOverdue(p: { status: string; dueDate: Date | null }, today: CalendarDate | Date): boolean {
  if (p.dueDate == null) return p.status === "OVERDUE";
  return isPaymentOverdue({ status: p.status, dueDate: p.dueDate }, today);
}

/**
 * The status an OPEN charge should have on `today`: OVERDUE once its due date
 * passed (e.g. when a pix allocation is undone, a late charge goes back to
 * OVERDUE, not PENDING).
 */
export function openStatusOn(dueDate: Date | string | null, today: CalendarDate | Date): "PENDING" | "OVERDUE" {
  return isPaymentOverdue({ status: "PENDING", dueDate }, today) ? "OVERDUE" : "PENDING";
}
