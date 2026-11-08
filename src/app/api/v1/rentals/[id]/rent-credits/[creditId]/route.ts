import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { rentalBillingView } from "../../billing/billing-view";

export const OPTIONS = preflight;

/** DELETE /api/v1/rentals/:id/rent-credits/:creditId → billing. */
export const DELETE = apiRoute<{ params: Promise<{ id: string; creditId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id, creditId } = await params;
    await container.rentals.removeRentCredit(id, creditId);
    return NextResponse.json(await rentalBillingView(id));
  },
);
