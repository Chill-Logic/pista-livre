import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { rentalBillingView } from "../../billing/billing-view";

export const OPTIONS = preflight;

/** DELETE /api/v1/rentals/:id/rate-segments/last → billing. Undoes the LAST segment (typed wrong); the first can't go (422). */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.rentals.removeLastRateSegment(id);
    return NextResponse.json(await rentalBillingView(id));
  },
);
