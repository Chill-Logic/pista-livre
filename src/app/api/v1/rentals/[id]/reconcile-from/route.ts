import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { optIsoDate, readJson } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../billing/billing-view";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/rentals/:id/reconcile-from {from: YYYY-MM-DD|null} → billing.
 * "Contar a partir de" of the reconciliation; null = from the 1st rent charge.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = await readJson(req);
    await container.rentals.setRentReconcileFrom(id, optIsoDate(body.from, "from"));
    return NextResponse.json(await rentalBillingView(id));
  },
);
