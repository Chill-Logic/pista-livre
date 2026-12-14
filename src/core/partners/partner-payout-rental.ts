/**
 * A rental as the partner's payout sees it (days, charges, receipts), from the
 * customer's rent statement — and rent paid BEFORE it falls due (12/12/2026: Cleiton
 * paid on 12/12 the month that falls due on 15/12 and the partner's statement
 * still said "A vencer"). The customer's statement keeps the cycle in progress
 * out of the account (a charge not due yet doesn't even enter it); here the same statement,
 * rebuilt as if today were the last due day ahead, puts that credit on the
 * days, oldest first. The earlier days come out exactly the same (same
 * cascade, same payments): only the not-yet-due days it PAYS are taken.
 */
import { buildRentStatement } from "../rentals/rent-statement";
import type { Payment } from "../payments/payment.entity";
import type { Rental } from "../rentals/rental.entity";
import type { PayoutCycle, PayoutRental } from "./partner-payout";

type ReceiptLike = NonNullable<Parameters<typeof buildRentStatement>[0]["receipts"]>[number];

export function payoutRentalFacts(input: {
  rental: Rental;
  charges: Payment[];
  receipts: ReceiptLike[];
  /** Today in Brasília (calendar day, midnight UTC). */
  today: Date;
}): PayoutRental | null {
  const { rental, charges, receipts, today } = input;
  const statement = buildRentStatement({ rental, charges, receipts, today, mode: "OLDEST" });
  if (!statement) return null;
  // Forecast (owner, 10/12/2026: "quantas vezes aquele cliente ainda deve
  // pagar"): the same rental's rules (and its charges already issued, which
  // anchor the cycles) as if today were the last day of the month give the
  // cycles still to come (dates + due day). Only the days after the real
  // statement's last one are taken, never as paid.
  const lastDay = statement.days.at(-1)?.date ?? today;
  const monthEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
  const future =
    rental.status === "ACTIVE" && lastDay < monthEnd
      ? buildRentStatement({ rental, charges, receipts: [], today: monthEnd, mode: "OLDEST" })
      : null;
  const projected = (future?.days ?? []).filter(
    (d) => d.date > lastDay && d.date <= monthEnd && d.state !== "WAIVED" && d.state !== "OFF" && d.rate > 0,
  );
  // Paid BEFORE it falls due (see the top of the file).
  const ahead = paidAhead(rental, charges, receipts, statement, projected, today);
  const earlyDay = (date: Date) => ahead?.days.get(date.getTime());
  const earlyCycle = (start: Date) => ahead?.cycles.get(start.getTime());
  /** Falls due today or later: not overdue yet, even when the statement counts it. */
  const dueToday = (due: Date) => due.getTime() >= today.getTime();
  // The charges (cycles) the statement shows line by line: the real ones,
  // then the ones still to come this month.
  const lastStart = statement.cycles.at(-1)?.start.getTime() ?? 0;
  const cycles: PayoutCycle[] = [
    ...statement.cycles,
    ...(future?.cycles ?? []).filter((c) => c.start.getTime() > lastStart && c.start <= monthEnd),
  ].map((c, i) => {
    const real = i < statement.cycles.length;
    const early = real && c.state !== "UPCOMING" ? undefined : earlyCycle(c.start);
    const source = early ?? (real ? c : null);
    const pays = source ? source.paidBy.filter((p) => p.kind === "payment") : [];
    return {
      start: c.start,
      end: c.end,
      due: c.due,
      daily: c.period === "DAILY",
      amount: c.amount,
      paid: early ? early.paid : real ? c.paid : 0,
      state: early ? early.state : real ? (c.state === "OPEN" && dueToday(c.due) ? "UPCOMING" : c.state) : "UPCOMING",
      paidAt: pays.length ? pays.reduce((m, p) => (p.at > m ? p.at : m), pays[0].at) : null,
    };
  });
  const dayFacts = (d: { date: Date; state: string; paidOn: Date | null; paidBy: { kind: string; payment: number }[]; cycleDue?: Date }, payments: { debtTransfer?: boolean }[]) => ({
    // Due today and unpaid is not late (owner, 14/12/2026: "pagar no dia não
    // é atraso"): the partner sees it as still to come, like the rest.
    state: (d.state === "OPEN" || d.state === "PARTIAL") && d.cycleDue && dueToday(d.cycleDue) ? "UPCOMING" : d.state,
    paidOn: d.paidOn,
    discountOnly: d.state === "PAID" && d.paidBy.length > 0 && d.paidBy.every((p) => p.kind === "credit"),
    debtOnly: d.state === "PAID" && d.paidBy.length > 0 && d.paidBy.every((p) => payments[p.payment]?.debtTransfer),
  });
  return {
    id: rental.id,
    code: rental.code,
    customerName: rental.customer.name,
    vehicleId: rental.vehicle.id,
    days: [
      ...statement.days.map((d) => {
        const early = d.state === "UPCOMING" ? earlyDay(d.date) : undefined;
        return {
          date: d.date,
          ...(early ? dayFacts(early, ahead!.payments) : dayFacts(d, statement.payments)),
          due: d.period === "DAILY" ? null : d.cycleDue,
          cycleStart: d.cycleStart,
        } as PayoutRental["days"][number];
      }),
      ...projected.map((d) => {
        const early = earlyDay(d.date);
        return {
          date: d.date,
          ...(early ? dayFacts(early, ahead!.payments) : { state: "UPCOMING" as const, paidOn: null, discountOnly: false }),
          due: d.period === "DAILY" ? null : d.cycleDue,
          cycleStart: d.cycleStart,
          projected: true,
        } as PayoutRental["days"][number];
      }),
    ],
    cycles,
    // The money paid ahead is received money too ("Até hoje"/Recebido).
    receipts: (ahead?.payments ?? statement.payments)
      .filter((p) => p.kind === "payment" && p.amount > 0)
      .map((p) => ({ paidAt: p.paidAt, amount: p.amount })),
  };
}

type Statement = NonNullable<ReturnType<typeof buildRentStatement>>;

/**
 * The days (and cycles) not yet due that the money already received pays:
 * the statement rebuilt as if today were the last due day ahead, keeping
 * only what it marks PAID or PARTIAL. Null when nothing was paid ahead.
 */
export function paidAhead(
  rental: Parameters<typeof buildRentStatement>[0]["rental"],
  charges: Parameters<typeof buildRentStatement>[0]["charges"],
  receipts: NonNullable<Parameters<typeof buildRentStatement>[0]["receipts"]>,
  statement: Statement,
  projected: Statement["days"],
  today: Date,
): { days: Map<number, Statement["days"][number]>; cycles: Map<number, Statement["cycles"][number]>; payments: Statement["payments"] } | null {
  // Not gated on the statement's credit: a charge that is not due yet doesn't
  // even enter it, so the money paid ahead shows up nowhere until the due day.
  const notDue = [...statement.days.filter((d) => d.state === "UPCOMING"), ...projected];
  const horizon = notDue.reduce((m, d) => (d.cycleDue > m ? d.cycleDue : m), today);
  if (horizon <= today) return null;
  const ahead = buildRentStatement({ rental, charges, receipts, today: horizon, mode: "OLDEST" });
  if (!ahead) return null;
  const notDueKeys = new Set(notDue.map((d) => d.date.getTime()));
  // Only money that already came in (paid up to today) pays a day ahead.
  if (!ahead.payments.some((p) => p.paidAt <= today)) return null;
  return {
    days: new Map(ahead.days.filter((d) => d.state === "PAID" && notDueKeys.has(d.date.getTime())).map((d) => [d.date.getTime(), d])),
    cycles: new Map(
      ahead.cycles.filter((c) => c.state === "PAID" || c.state === "PARTIAL").map((c) => [c.start.getTime(), c]),
    ),
    payments: ahead.payments,
  };
}
