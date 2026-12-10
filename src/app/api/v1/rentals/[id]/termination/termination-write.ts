import { isPaidStatus } from "@/app/api/v1/charges/charge-write";
import { isPaymentOpen } from "@/core/payments/overdue";
import { isManualPayment, type Payment } from "@/core/payments/payment.entity";
import type { Rental } from "@/core/rentals/rental.entity";
import { container } from "@/infra/container";
import { actorName } from "@/app/api/v1/actor";

/** The termination as the STAFF sees it (reasons included), or null. */
export async function terminationDto(r: Rental) {
  if (!r.termination) return null;
  const t = r.termination;
  return {
    date: t.date,
    reasons: t.reasons,
    otherReason: t.otherReason,
    notes: t.notes,
    byName: await actorName({ userId: t.byUserId, customerId: null }),
    at: t.at,
  };
}

/**
 * The charges a termination on `day` (YYYY-MM-DD) cancels: still OPEN and due
 * AFTER that day — both Asaas and manual. The ones due up to the day stay open
 * (the customer's debt).
 */
export async function chargesToCancel(rentalId: string, day: string): Promise<Payment[]> {
  const limit = new Date(`${day}T00:00:00.000Z`).getTime();
  const charges = await container.billing.listChargesByRental(rentalId);
  return charges.filter(
    (c) =>
      !isPaidStatus(c.status) &&
      isPaymentOpen(c) &&
      c.dueDate != null &&
      c.dueDate.getTime() > limit,
  );
}

export const chargeChannel = (c: Payment) => (isManualPayment(c) ? "manual" : "asaas");
