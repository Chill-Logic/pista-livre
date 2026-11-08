import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { isoDate, money, optText, readJson } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../billing/billing-view";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/rent-credits {date, amount, reason, showInReport?}
 * → billing. A discount in MONEY off the rent (e.g. a R$ 50 maintenance the
 * lessee paid, taken off the week) — any period. Counts as payment: pays the
 * oldest rent; the statement lists it as "Desconto (motivo)".
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = await readJson(req);
    await container.rentals.addRentCredit(id, {
      date: isoDate(body.date, "date", "Informe o dia"),
      amount: money(body.amount, "amount"),
      reason: optText(body.reason),
      showInReport: body.showInReport === true,
    });
    return NextResponse.json(await rentalBillingView(id));
  },
);
