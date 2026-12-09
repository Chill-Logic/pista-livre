import { NextResponse } from "next/server";
import { isPendingFirstChargeDue } from "@/core/rentals/rent-schedule";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { emitFirstRentCharge } from "@/lib/rentals/first-rent-charge";
import { chargeDtoById } from "@/app/api/v1/charges/charge-dto";
import { optIsoDate, readJson } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../billing/billing-view";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/rentals/:id/auto-billing {enabled, channel? (asaas|manual),
 * firstDueDate?, firstChargeAmount? (FULL|PRORATED), firstChargeWhen?
 * (NOW|NEAR_DUE, default NOW)} → {billing, firstCharge: Cobrança|null,
 * firstChargeError: string|null}. IK. Turning ON (ACTIVE only, else 409) with
 * `firstDueDate`:
 * - NOW: emits the 1st rent charge right away (deduped by day; the hourly job
 *   anchors the series on it). Best-effort: a provider failure doesn't undo
 *   the switch — it comes back in `firstChargeError`.
 * - NEAR_DUE: the date (not in the past) is kept on the rental and the job
 *   emits it on the lead day of the period (daily same day, weekly 3 days
 *   before, monthly 10); until then nothing else is issued. Already inside the
 *   lead window = issued now, as the job would.
 * PRORATED (post-paid, when the start→due piece is shorter than a cycle; see
 * GET .../auto-billing/first-charge) charges only those days. Turning OFF keeps
 * the channel for next time and drops a pending 1st charge.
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
      const amount = body.firstChargeAmount === "PRORATED" ? "PRORATED" : "FULL";
      const nearDue = body.enabled && body.firstChargeWhen === "NEAR_DUE";
      if (nearDue) {
        if (!firstDueDate) {
          throw new ValidationError("Dados inválidos", { firstDueDate: "Informe a data da primeira cobrança" });
        }
        const today = todayCalendarInBrasilia().toISOString().slice(0, 10);
        if (firstDueDate < today) {
          throw new ValidationError("Dados inválidos", {
            firstDueDate: "Para emitir perto do vencimento, a data não pode ter passado",
          });
        }
      }
      const pending = nearDue && firstDueDate ? { dueDate: firstDueDate, amount } as const : null;
      const rental = await container.rentals.setAutoBilling(id, body.enabled, channel, pending); // 404 / 409

      // NOW, or NEAR_DUE already inside the lead window: out it goes.
      const emitNow =
        body.enabled &&
        firstDueDate &&
        (!nearDue || isPendingFirstChargeDue(rental.ratePeriod, new Date(firstDueDate), new Date()));
      let firstCharge = null;
      let firstChargeError: string | null = null;
      if (emitNow && firstDueDate) {
        try {
          const paymentId = await emitFirstRentCharge(id, { dueDate: firstDueDate, amount, channel });
          if (pending) await container.rentals.clearPendingFirstCharge(id);
          if (paymentId) firstCharge = await chargeDtoById(paymentId);
        } catch (error) {
          // NEAR_DUE keeps the pending charge: the job tries again next hour.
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
