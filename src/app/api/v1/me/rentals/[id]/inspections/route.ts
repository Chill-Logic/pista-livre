import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { ownOpenRental, readForm } from "../../../me-write";
import { readInspectionForm } from "@/app/api/v1/inspections/inspection-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/rentals/:id/inspections — multipart/form-data, ALL in one
 * request (an inspection is one event): `type` (FULL|KM, default FULL),
 * `mileage`, `notes?`, one file per photo requirement as `photo_<key>` and each
 * check as `check_<key>` ("true"/"1"/"on" = ok; absent = not ok). Requirements
 * come from GET /me/rentals/:id/sections (vehicle type). KM type takes no
 * photos/checks. Missing required photo → 422; closed rental → 409.
 * → 201 {id}. Same rule as /area-cliente (performedBy LESSEE).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    const rental = await ownOpenRental(id, customer.id);
    const form = await readForm(req);

    const { type, mileage, notes, photos, checks } = await readInspectionForm(form, rental.vehicle.id);

    const inspection = await container.inspections.create({
      vehicleId: rental.vehicle.id,
      rentalId: id,
      type,
      performedBy: "LESSEE",
      performedByCustomerId: customer.id,
      mileage,
      notes,
      photos,
      checks,
    });
    return NextResponse.json({ id: inspection.id }, { status: 201 });
  },
);
