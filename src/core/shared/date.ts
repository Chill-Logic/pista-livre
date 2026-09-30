// The app runs on servers set to UTC, but "today" is a Brazilian business day.
// Anything that asks "what day is it?" (and not "what instant is it?") must go
// through here, or a request at 22h BRT would already be answered with tomorrow.
const TZ = "America/Sao_Paulo";

export interface CalendarParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

/** The calendar day an instant falls on, in Brasília time. */
export function calendarPartsInBrasilia(reference: Date = new Date()): CalendarParts {
  // "en-CA" formats as YYYY-MM-DD, which parses without locale guesswork.
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(reference)
    .split("-")
    .map(Number);

  return { year, month, day };
}
