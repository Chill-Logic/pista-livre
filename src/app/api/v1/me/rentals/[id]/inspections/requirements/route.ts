import { NextResponse } from "next/server";
import type { InspectionRequirement } from "@/core/inspections/inspection.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { ownRental } from "../../../../me-dto";

export const OPTIONS = preflight;

const toDto = (r: InspectionRequirement) => ({
  key: r.key,
  label: r.label,
  required: r.required,
});

/**
 * GET /api/v1/me/rentals/:id/inspections/requirements → {photos[{key, label,
 * required}], checks[...]} for the rental's vehicle type, in order — what the
 * portal inspection form asks (`photo_<key>`, `check_<key>`). Mileage is built in.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    const rental = await ownRental(id, customer.id);
    const vehicle = await container.vehicles.getById(rental.vehicle.id);
    const reqs = [
      ...(await container.inspectionRequirements.listByVehicleType(vehicle.type.id)),
    ].sort((a, b) => a.position - b.position);
    return NextResponse.json({
      photos: reqs.filter((r) => r.kind === "PHOTO").map(toDto),
      checks: reqs.filter((r) => r.kind === "CHECK").map(toDto),
    });
  },
);
