import type { Rental } from "./rental.entity";

/** Strip a date to its UTC calendar day (00:00 UTC). */
function utcDay(d: Date): Date {
  const x = new Date(d);
  return new Date(
    Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()),
  );
}

/**
 * Next rent due date on/after `from`, per the contract periodicity and anchor
 * (weekly → paymentWeekday, else the day/month of the start date). The
 * prepaid/postpaid timing is documented on the rental and surfaced to the user
 * at enable time; the anchored date is the same either way once running.
 * Returns a UTC calendar date, or null if the periodicity is unknown.
 */
export function nextRentDueDate(rental: Rental, from: Date): Date | null {
  const f = utcDay(from);
  const start = utcDay(rental.startDate);

  switch (rental.ratePeriod) {
    case "DAILY":
      return f;

    case "WEEKLY": {
      const weekday = rental.paymentWeekday ?? start.getUTCDay();
      const d = new Date(f);
      d.setUTCDate(d.getUTCDate() + ((weekday - d.getUTCDay() + 7) % 7));
      return d;
    }

    case "MONTHLY": {
      const day = start.getUTCDate();
      let d = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), day));
      if (d < f) d = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, day));
      return d;
    }

    case "YEARLY": {
      const day = start.getUTCDate();
      const month = start.getUTCMonth();
      let d = new Date(Date.UTC(f.getUTCFullYear(), month, day));
      if (d < f) d = new Date(Date.UTC(f.getUTCFullYear() + 1, month, day));
      return d;
    }

    default:
      return null;
  }
}

/** Advance a date by one rent cycle, per the contract periodicity (UTC). */
export function addRentPeriod(date: Date, ratePeriod: string): Date {
  const d = utcDay(date);
  switch (ratePeriod) {
    case "DAILY":
      d.setUTCDate(d.getUTCDate() + 1);
      break;
    case "WEEKLY":
      d.setUTCDate(d.getUTCDate() + 7);
      break;
    case "MONTHLY":
      d.setUTCMonth(d.getUTCMonth() + 1);
      break;
    case "YEARLY":
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      break;
  }
  return d;
}
