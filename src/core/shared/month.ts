import { calendarPartsInBrasilia } from "./date";

// A competence month as "YYYY-MM" — how the API speaks and how months sort.
// In the database a month is its 1st day at midnight UTC (a calendar date).
export type MonthKey = string;

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isMonthKey(value: unknown): value is MonthKey {
  return typeof value === "string" && MONTH_KEY.test(value);
}

/** The month a calendar date (midnight UTC) falls in. */
export function monthKeyOf(date: Date): MonthKey {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** 1st day of the month, midnight UTC — how `competence`/`startsOn` are stored. */
export function monthStart(key: MonthKey): Date {
  const [year, month] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 1));
}

export function addMonths(key: MonthKey, months: number): MonthKey {
  const [year, month] = key.split("-").map(Number);
  return monthKeyOf(new Date(Date.UTC(year, month - 1 + months, 1)));
}

/** The month it is now in Brasília (not on the UTC server clock). */
export function currentMonthKey(reference: Date = new Date()): MonthKey {
  const { year, month } = calendarPartsInBrasilia(reference);
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Every month from `from` to `to`, both included (empty when from > to). */
export function monthRange(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  for (let key = from; key <= to; key = addMonths(key, 1)) out.push(key);
  return out;
}

/** The day `day` of the month; a short month falls back to its last day. */
export function dayOfMonth(key: MonthKey, day: number): Date {
  const [year, month] = key.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1, Math.min(day, last)));
}
