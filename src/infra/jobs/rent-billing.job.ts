import { container } from "@/infra/container";
import { nextRentDueDate } from "@/core/rentals/rent-schedule";
import { buildChargeDescription } from "@/lib/charge-description";

/**
 * Daily rent auto-billing. For each ACTIVE rental with auto-billing on, ensures
 * the next rent charge (per periodicity) exists — creating it once (dedup by our
 * own Payment rows). Idempotent, so it's safe to run more than once a day.
 * Manual charges are unaffected. Emits the standard description.
 */
export async function runRentBillingJob(
  now = new Date(),
): Promise<{ created: number; skipped: number }> {
  const rentals = await container.rentals.listAutoBillingActive();
  let created = 0;
  let skipped = 0;

  for (const rental of rentals) {
    const due = nextRentDueDate(rental, now);
    if (!due) {
      skipped++;
      continue;
    }
    if (await container.billing.hasRentChargeOn(rental.id, due)) {
      skipped++;
      continue;
    }

    await container.billing.createCharge({
      rentalId: rental.id,
      customerId: rental.customer.id,
      purpose: "RENT",
      method: rental.paymentMethod ?? "PIX",
      amount: rental.rate,
      dueDate: due.toISOString().slice(0, 10),
      description: buildChargeDescription({
        purpose: "RENT",
        ratePeriod: rental.ratePeriod,
        vehicle: rental.vehicle,
        code: rental.code,
      }),
    });
    created++;
  }

  return { created, skipped };
}
