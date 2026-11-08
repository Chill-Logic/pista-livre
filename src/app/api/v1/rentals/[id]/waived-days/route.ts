import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { isoDate, optText, readJson } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../billing/billing-view";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/waived-days {date, reason?, showInReport?} →
 * billing. A specific day that doesn't charge (e.g. discounted for a
 * maintenance the lessee paid) — the scheduler skips it, it doesn't count in
 * the balance. `showInReport`: the reason goes to the customer's statement.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = await readJson(req);
    await container.rentals.addBillingWaivedDay(id, {
      date: isoDate(body.date, "date", "Informe o dia"),
      reason: optText(body.reason),
      showInReport: body.showInReport === true,
    });
    return NextResponse.json(await rentalBillingView(id));
  },
);
