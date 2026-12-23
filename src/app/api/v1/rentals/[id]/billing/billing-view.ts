import {
  rateOn,
  firstUncoveredDay,
  isoDay,
  rateSegmentsOf,
  rentCyclesFrom,
  contractEndOf,
} from "@/core/rentals/rate-segments";
import { reconcileRent } from "@/core/rentals/rent-reconciliation";
import { nextRentDueDate, rentChargeIssueDate, rentLeadDays } from "@/core/rentals/rent-schedule";
import { maxMonthDay } from "@/core/rentals/due-change";
import { buildRentStatement } from "@/core/rentals/rent-statement";
import { isRentVoid } from "@/core/rentals/rent-ledger";
import { daysToContractEnd, isTermExpired } from "@/core/rentals/contract-end";
import { todayCalendarInBrasilia, todayISOInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";

export interface BillingPeriod {
  from: string | null;
  through: string | null;
}

/**
 * Everything the rental's billing cards read (gestão: automação, "Valores da
 * locação", dias sem cobrança, abonos, descontos, pix recebidos, conciliação),
 * computed by the same core functions. It is also the body of every billing
 * rule write, so the SPA refreshes all those cards from one response.
 */
export async function rentalBillingView(rentalId: string, period: BillingPeriod = { from: null, through: null }) {
  const rental = await container.rentals.getById(rentalId); // 404
  const [charges, lastRentCharge, receipts, debts] = await Promise.all([
    container.billing.listChargesByRental(rentalId),
    container.billing.latestRentCharge(rentalId),
    container.rentReceipts.listForRental(rentalId),
    container.customerDebts.overview(rental.customer.id),
  ]);
  const today = todayCalendarInBrasilia();
  const todayISO = todayISOInBrasilia();

  const segments = rateSegmentsOf(rental);
  const current = [...segments].reverse().find((s) => s.from <= todayISO) ?? segments[0];
  // The next charge to come: after the last rent charge, the cycle that
  // follows it (what the job will issue); none yet, the 1st-charge suggestion.
  let next: { due: Date; amount: number } | null = null;
  if (lastRentCharge) {
    for (const cycle of rentCyclesFrom(rental, firstUncoveredDay(rental, lastRentCharge, today), rental.rentBillingTiming, 60)) {
      if (cycle.amount > 0) {
        next = { due: cycle.due, amount: cycle.amount };
        break;
      }
    }
  } else {
    const due = nextRentDueDate(rental, new Date());
    const end = contractEndOf(rental);
    next = due && !(end && due > end) ? { due, amount: rateOn(rental, due) } : null;
  }

  const pending = rental.pendingFirstCharge;
  if (pending) {
    const due = new Date(`${pending.dueDate}T00:00:00.000Z`);
    next = { due, amount: rateOn(rental, due) };
  }

  const reconcileInput = {
    rental,
    charges,
    receipts: receipts.receipts,
    today,
    period: {
      from: period.from ? new Date(`${period.from}T00:00:00Z`) : null,
      through: period.through ? new Date(`${period.through}T00:00:00Z`) : null,
    },
  };
  const reconciliation = reconcileRent(reconcileInput);
  const statement = buildRentStatement(reconcileInput);
  const debtPart =
    reconciliation
      ? debts.applied
          .filter(
            (a) =>
              a.rentalId === rentalId &&
              a.date >= reconciliation.from &&
              a.date <= reconciliation.through,
          )
          .reduce((sum, a) => sum + a.toDebt, 0)
      : 0;

  // Charges by due date (newest first) with the waived days in between — or
  // the waived day reads as an unexplained hole in the daily sequence.
  const dayOf = (d: Date | null, fallback: Date) => (d ?? fallback).toISOString().slice(0, 10);
  const timeline = [
    ...charges.map((c) => ({
      kind: "charge" as const,
      date: dayOf(c.dueDate, c.createdAt),
      chargeId: c.id,
    })),
    ...rental.billingWaivedDays.map((w) => ({
      kind: "waived" as const,
      date: w.date,
      reason: w.reason,
      showInReport: w.showInReport,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  return {
    rentalId,
    /** yyyy-mm-dd in Brasília — "today" for every rule here. */
    today: todayISO,
    ratePeriod: rental.ratePeriod,
    /** The weekday agreed for the payment (0 = Sunday), null when not set. */
    paymentWeekday: rental.paymentWeekday ?? null,
    autoBilling: {
      enabled: rental.autoBillingEnabled,
      channel: rental.billingChannel,
      timing: rental.rentBillingTiming,
      /** Only an ACTIVE rental can turn it on. */
      canEnable: rental.status === "ACTIVE",
      /** Next charge: after the last rent charge, the cycle that follows; none yet, the suggested 1st one (editable). */
      nextDueDate: next ? isoDay(next.due) : null,
      nextAmount: next ? next.amount : null,
      /**
       * The contract end (yyyy-mm-dd, null = open): the automation bills up to
       * it (the last week/month prorated) and stops. `termExpired` = it passed
       * and the rental is still active (billing stopped until someone ends the
       * rental or extends the date); `daysToEnd` counts down (null = open).
       */
      endsOn: rental.endDate ? isoDay(new Date(rental.endDate)) : null,
      daysToEnd: daysToContractEnd(rental, today),
      termExpired: isTermExpired(rental, today),
      /** How many days before the due date the job issues a rent charge (daily 0, weekly 3, monthly 10). */
      leadDays: rentLeadDays(rental.ratePeriod),
      /** 1st charge left for "near the due date": the job issues it on `issueOn`. */
      pendingFirstCharge: pending
        ? {
            dueDate: pending.dueDate,
            amount: pending.amount,
            issueOn: isoDay(rentChargeIssueDate(rental.ratePeriod, new Date(`${pending.dueDate}T00:00:00.000Z`))),
          }
        : null,
    },
    rateSegments: {
      items: segments,
      current,
      /** A new segment must start AFTER this (only appends at the end). */
      minFrom: segments[segments.length - 1].from,
      /** First day the last rent charge doesn't cover — the dialog's suggestion. */
      firstUncovered: isoDay(firstUncoveredDay(rental, lastRentCharge, today)),
      /** Customer settled every debt but the rate still splits a share for it. */
      debtsSettled: debts.standings.length > 0 && debts.totalBalance <= 0,
    },
    /** "Trocar vencimento": the last day of the month it accepts (by the timing). */
    dueChange: { maxMonthDay: maxMonthDay(rental.rentBillingTiming) },
    skipWeekdays: rental.billingSkipWeekdays,
    waivedDays: rental.billingWaivedDays,
    rentCredits: rental.rentCredits,
    reconcileFrom: rental.rentReconcileFrom,
    receipts: { items: receipts.receipts, credit: receipts.credit },
    /** null outside the reconciled case (same as the gestão hides the card). */
    reconciliation,
    /** Cancelled/withdrawn rental: no rent and no debt (a reissue carries them). */
    rentVoid: isRentVoid(rental),
    paidThrough: statement?.paidThrough ?? null,
    debtPart: Math.round(debtPart * 100) / 100,
    /** The "Cobranças" list order: `charge` → the item of GET .../charges by `chargeId`. */
    timeline,
    period,
  };
}
