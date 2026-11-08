import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { ownRental } from "../../../me-dto";
import { portalSections } from "../../../portal-sections";

export const OPTIONS = preflight;

/**
 * GET /api/v1/me/rentals/:id/sections → everything the portal's rental page
 * shows, with the same progressive disclosure (see portal-sections.ts).
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    return NextResponse.json(await portalSections(await ownRental(id, customer.id)));
  },
);
