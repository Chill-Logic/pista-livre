import { NextResponse } from "next/server";
import { dueDayFor } from "@/core/shared/business-day";
import { firstChargeProration } from "@/core/rentals/first-charge-proration";
import { rateOn } from "@/core/rentals/rate-segments";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { buildChargeDescription } from "@/lib/charge-description";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { chargeDtoById } from "@/app/api/v1/charges/charge-dto";
import { optIsoDate, readJson } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../billing/billing-view";

export const OPTIONS = preflight;

const br = (iso: string) => iso.split("-").reverse().join("/");

/** On the charge (Asaas prints it on the invoice): why the client pays less. */
function prorationNote(p: { days: number; cycleDays: number; from: string; through: string; extended: boolean }) {
  return p.extended
    ? `Inclui ${p.days} dias (${br(p.from)} a ${br(p.through)}): o ciclo e os dias desde o início da locação`
    : `Proporcional: ${p.days} de ${p.cycleDays} dias (${br(p.from)} a ${br(p.through)})`;
}

/**
 * PUT /api/v1/rentals/:id/auto-billing {enabled, channel? (asaas|manual),
 * firstDueDate?, firstChargeAmount? (FULL|PRORATED)} → {billing, firstCharge: Cobrança|null, firstChargeError:
 * string|null}. IK. Turning ON (ACTIVE only, else 409) with `firstDueDate`
 * emits the 1st rent charge right away (deduped by day; the hourly job anchors
 * the series on it). Like the gestão it's best-effort: a provider failure there
 * doesn't undo the switch — it comes back in `firstChargeError`. PRORATED
 * (post-paid, when the start→due piece is shorter than a cycle; see
 * GET .../auto-billing/first-charge) charges only those days and, once the
 * charge exists, records the cut so the statement and the job see the same
 * piece. Turning OFF
 * keeps the channel for next time.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = await readJson(req);
      if (typeof body.enabled !== "boolean") {
        throw new ValidationError("Dados inválidos", { enabled: "Informe se liga ou desliga" });
      }
      const channel = body.channel === "manual" ? "manual" : "asaas";
      const firstDueDate = body.enabled ? optIsoDate(body.firstDueDate, "firstDueDate") : null;
      const prorate = body.firstChargeAmount === "PRORATED";
      await container.rentals.setAutoBilling(id, body.enabled, channel); // 404 / 409

      let firstCharge = null;
      let firstChargeError: string | null = null;
      if (body.enabled && firstDueDate) {
        try {
          const rental = await container.rentals.getById(id);
          if (!(await container.billing.hasRentChargeOn(id, new Date(firstDueDate)))) {
            const fresh = !(await container.billing.listStoredChargesByRental(id)).some((c) => c.purpose === "RENT");
            const proration = prorate ? firstChargeProration(rental, new Date(firstDueDate), { fresh }) : null;
            // Full first charge on a rental without rent charges: drop old cuts too.
            if (fresh && !proration) await container.rentals.clearStaleRestarts(id);
            // Domingo/feriado: vence no dia útil anterior; a vigência segue a data escolhida.
            const due =
              rental.ratePeriod === "DAILY"
                ? firstDueDate
                : dueDayFor(new Date(firstDueDate)).toISOString().slice(0, 10);
            const payment = await container.billing.createCharge({
              channel,
              rentalId: id,
              customerId: rental.customer.id,
              purpose: "RENT",
              method: rental.paymentMethod ?? "PIX",
              amount: proration ? proration.prorated : rateOn(rental, new Date(firstDueDate)),
              dueDate: due,
              ...(due !== firstDueDate ? { referenceDate: firstDueDate } : {}),
              description: buildChargeDescription({
                purpose: "RENT",
                ratePeriod: rental.ratePeriod,
                vehicle: rental.vehicle,
                code: rental.code,
                note: proration ? prorationNote(proration) : null,
              }),
            });
            if (proration) await container.rentals.applyFirstChargeProration(id, proration, { fresh });
            firstCharge = await chargeDtoById(payment.id);
          }
        } catch (error) {
          console.warn("[api/v1 auto-billing] first charge failed:", error);
          firstChargeError = (error as Error).message || "Falha ao emitir a 1ª cobrança";
        }
      }
      return NextResponse.json({
        billing: await rentalBillingView(id),
        firstCharge,
        firstChargeError,
      });
    }, apiErrorResponse);
  },
);
