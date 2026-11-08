import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { isoDate } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../../billing/billing-view";

export const OPTIONS = preflight;

/**
 * DELETE /api/v1/rentals/:id/waived-days/:date (YYYY-MM-DD) → billing. A day
 * the weekday rule still skips can't be un-waived (422 — the job would waive
 * it again; change the rule instead).
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string; date: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id, date } = await params;
    await container.rentals.removeBillingWaivedDay(id, isoDate(date, "date", "Dia inválido"));
    return NextResponse.json(await rentalBillingView(id));
  },
);
