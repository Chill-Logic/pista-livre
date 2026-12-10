import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toRentalDetailDto } from "../../rental-dto";
import { chargesToCancel, terminationDto } from "./termination-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/termination {date (YYYY-MM-DD), reasons: [END_OF_TERM
 * | CUSTOMER_REQUEST | NON_PAYMENT | VEHICLE_REPOSSESSED | CLAIM | BREACH |
 * OTHER] (≥ 1), otherReason? (required with OTHER), notes?} → {rental (detail +
 * termination), cancelledCharges[{id}], failures[{id, message}]}. IK.
 * RESCINDIR — the only way out of an ACTIVE rental (else 409): status RETURNED,
 * endDate = date (billing/statement go up to it), the termination recorded,
 * auto-billing OFF, vehicle AVAILABLE (SYSTEM). Then the open charges due AFTER
 * `date` are cancelled (deleted at Asaas + here; manual ones here) — each one
 * independently: a provider failure does NOT undo the termination, it comes
 * back in `failures` (cancel it later via DELETE /charges/:id). Date before the
 * start or in the future → 422 `fields.date`; no reason → 422 `fields.reasons`;
 * OTHER without text → 422 `fields.otherReason`.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      const date = typeof body.date === "string" ? body.date.trim() : "";
      const rental = await container.rentals.terminate(id, {
        date,
        reasons: Array.isArray(body.reasons) ? body.reasons.map(String) : [],
        otherReason: typeof body.otherReason === "string" ? body.otherReason : null,
        notes: typeof body.notes === "string" ? body.notes : null,
        byUserId: staff.id,
        today: todayCalendarInBrasilia(),
      });

      const cancelledCharges: { id: string }[] = [];
      const failures: { id: string; message: string }[] = [];
      for (const charge of await chargesToCancel(id, date)) {
        try {
          await container.billing.deleteCharge(charge.id);
          await container.documents.deleteByOwner("PAYMENT", charge.id);
          cancelledCharges.push({ id: charge.id });
        } catch (error) {
          failures.push({ id: charge.id, message: (error as Error).message || "Falha ao cancelar" });
        }
      }

      return NextResponse.json({
        rental: { ...toRentalDetailDto(rental), termination: await terminationDto(rental) },
        cancelledCharges,
        failures,
      });
    }, apiErrorResponse);
  },
);
