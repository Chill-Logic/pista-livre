import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { ownRental, rentalBillingDayLabel, toPortalRentalDto } from "../../me-dto";

export const OPTIONS = preflight;

/** GET /api/v1/me/rentals/:id → one of the customer's rentals (404 if not theirs). */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    const rental = await ownRental(id, customer.id);
    return NextResponse.json({
      ...toPortalRentalDto(rental),
      billingDayLabel: await rentalBillingDayLabel(rental),
    });
  },
);
