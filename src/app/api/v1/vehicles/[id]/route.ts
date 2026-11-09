import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { withOwnership } from "../vehicle-ownership";
import { toDocumentDto, withSignatures } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import {
  activeRentalsByVehicle,
  currentMileageOf,
  toVehicleDto,
} from "../vehicle-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/vehicles/:id → the list item + km, active rental and documents.
 * Document `url` is the authenticated `/api/files/...` route (accepts Bearer).
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const vehicle = await container.vehicles.getById(id); // 404 if missing

    const [currentMileage, rentals, documents, links] = await Promise.all([
      currentMileageOf(id),
      activeRentalsByVehicle([id]),
      container.documents.listByOwner("VEHICLE", id),
      container.suppliers.linksByVehicle(id),
    ]);

    return NextResponse.json(await withSignatures({
      ...toVehicleDto(vehicle),
      // Still required by PUT (the gestão form keeps "Valor/Período da tarifa"),
      // so the edit form needs the current values to avoid overwriting them.
      rate: vehicle.rate,
      ratePeriod: vehicle.ratePeriod,
      currentMileage,
      activeRental: rentals.get(id) ?? null,
      documents: documents.map(toDocumentDto),
      /** "Custos fixos do veículo": the per-vehicle value is what counts in the projection. */
      suppliers: links.map((l) => ({
        linkId: l.id,
        supplier: { id: l.supplierId, name: l.supplierName },
        monthlyAmount: l.monthlyAmount,
        active: l.active,
      })),
    }));
  },
);

/** PUT /api/v1/vehicles/:id — same body as POST (full replace, as the form). */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const current = await container.vehicles.getById(id); // 404
    const vehicle = await container.vehicles.update(id, await withOwnership(body, current));
    return NextResponse.json(toVehicleDto(vehicle));
  },
);

/**
 * DELETE /api/v1/vehicles/:id → 204. Removes the vehicle's documents first
 * (rows + bucket), so nothing is orphaned — same as the gestão action.
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.vehicles.getById(id); // 404 before touching documents
    const docs = await container.documents.listByOwner("VEHICLE", id);
    for (const doc of docs) {
      await container.documents.delete(doc.id);
    }
    await container.vehicles.delete(id);
    return new Response(null, { status: 204 });
  },
);
