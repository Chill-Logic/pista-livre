import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { toBrl } from "@/core/exchange-rates/fx";
import { container } from "@/infra/container";
import { withOwnership } from "../vehicle-ownership";
import { toDocumentDto, withSignatures } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import {
  activeRentalsByVehicle,
  currentMileageOf,
  reportedMileageByVehicle,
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

    const [currentMileage, rentals, documents, links, fx] = await Promise.all([
      currentMileageOf(id),
      activeRentalsByVehicle([id]),
      container.documents.listByOwner("VEHICLE", id),
      container.suppliers.linksByVehicle(id),
      container.exchangeRates.table(),
    ]);
    const reported = await reportedMileageByVehicle([id], new Map([[id, currentMileage]]));

    return NextResponse.json(await withSignatures({
      ...toVehicleDto(vehicle),
      currentMileage,
      reportedMileage: reported.get(id) ?? null,
      activeRental: rentals.get(id) ?? null,
      documents: documents.map(toDocumentDto),
      /**
       * "Custos fixos do veículo": the per-vehicle value is what counts in the
       * projection. `monthlyAmount` is in `currency`; `monthlyAmountBrl` in reais.
       */
      suppliers: links.map((l) => ({
        linkId: l.id,
        supplier: { id: l.supplierId, name: l.supplierName },
        monthlyAmount: l.monthlyAmount,
        currency: l.currency,
        monthlyAmountBrl: toBrl(fx, l.monthlyAmount, l),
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
    const body = await readJsonBody<never>(req); // the service validates it (zod)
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
