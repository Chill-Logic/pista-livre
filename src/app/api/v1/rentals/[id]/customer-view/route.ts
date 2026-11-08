import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { rentalBillingDayLabel, toPortalRentalDto } from "@/app/api/v1/me/me-dto";
import { portalSections } from "@/app/api/v1/me/portal-sections";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/customer-view → {rental, sections}: "ver como
 * cliente" — EXACTLY what the lessee sees in the portal for this rental
 * (`rental` = GET /me/rentals/:id, `sections` = GET /me/rentals/:id/sections),
 * same progressive disclosure. Read-only, staff.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const rental = await container.rentals.getById(id); // 404
    const [billingDayLabel, sections] = await Promise.all([
      rentalBillingDayLabel(rental),
      portalSections(rental),
    ]);
    return NextResponse.json({
      rental: { ...toPortalRentalDto(rental), billingDayLabel },
      sections,
    });
  },
);
