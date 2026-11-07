import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { toPortalRentalDto } from "../me-dto";

export const OPTIONS = preflight;

/** GET /api/v1/me/rentals → the customer's own rentals (no pagination). */
export const GET = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const rentals = await container.rentals.listByCustomer(customer.id);
  return NextResponse.json({ items: rentals.map(toPortalRentalDto) });
});
