import { firstChargeProration } from "@/core/rentals/first-charge-proration";
import { rateOn } from "@/core/rentals/rate-segments";
import type { FirstChargeAmount } from "@/core/rentals/rental.entity";
import { isRentLike, type ChargeChannel } from "@/core/payments/payment.entity";
import { dueDayFor } from "@/core/shared/business-day";
import { isDuplicateRentCharge } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { buildChargeDescription } from "@/lib/charge-description";

const br = (iso: string) => iso.split("-").reverse().join("/");

/** On the charge (Asaas prints it on the invoice): why the client pays less. */
function prorationNote(p: { days: number; cycleDays: number; from: string; through: string; extended: boolean }) {
  return p.extended
    ? `Inclui ${p.days} dias (${br(p.from)} a ${br(p.through)}): o ciclo e os dias desde o início da locação`
    : `Proporcional: ${p.days} de ${p.cycleDays} dias (${br(p.from)} a ${br(p.through)})`;
}

/**
 * The 1st rent charge of the automation, on the day the staff chose: issued
 * right away when turning it on ("Emitir agora") or by the job on the lead day
 * ("Perto do vencimento"). Deduped by day — returns null when that day already
 * has a rent charge. PRORATED (post-paid, start→due shorter than a cycle)
 * charges only those days and records the cut so the statement and the job
 * see the same piece. The hourly job anchors the series on this charge.
 */
export async function emitFirstRentCharge(
  rentalId: string,
  input: { dueDate: string; amount: FirstChargeAmount; channel: ChargeChannel },
): Promise<string | null> {
  const { dueDate, channel } = input;
  const rental = await container.rentals.getById(rentalId);
  if (await container.billing.hasRentChargeOn(rentalId, new Date(dueDate))) return null;
  const fresh = !(await container.billing.listStoredChargesByRental(rentalId)).some((c) => isRentLike(c.purpose));
  const proration = input.amount === "PRORATED" ? firstChargeProration(rental, new Date(dueDate), { fresh }) : null;
  // Full first charge on a rental without rent charges: drop old cuts too.
  if (fresh && !proration) await container.rentals.clearStaleRestarts(rentalId);
  // Domingo/feriado: vence no próximo dia útil; a vigência segue a data escolhida.
  const due = rental.ratePeriod === "DAILY" ? dueDate : dueDayFor(new Date(dueDate)).toISOString().slice(0, 10);
  const payment = await container.billing
    .createCharge({
      channel,
      rentalId,
      customerId: rental.customer.id,
      purpose: "RENT",
      method: rental.paymentMethod ?? "PIX",
      amount: proration ? proration.prorated : rateOn(rental, new Date(dueDate)),
      dueDate: due,
      ...(due !== dueDate ? { referenceDate: dueDate } : {}),
      description: buildChargeDescription({
        purpose: "RENT",
        ratePeriod: rental.ratePeriod,
        vehicle: rental.vehicle,
        code: rental.code,
        note: proration ? prorationNote(proration) : null,
      }),
    })
    // Another emission took the day first (one series charge per day, by the
    // database): nothing to do, as with the check above.
    .catch((error: unknown) => {
      if (isDuplicateRentCharge(error)) return null;
      throw error;
    });
  if (!payment) return null;
  if (proration) await container.rentals.applyFirstChargeProration(rentalId, proration, { fresh });
  return payment.id;
}
