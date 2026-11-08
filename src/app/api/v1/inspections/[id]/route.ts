import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { actorName } from "@/app/api/v1/actor";
import { toDocumentDto, withSignatures } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/inspections/:id → summary + photos (each with its document) +
 * checks, in the requirement order.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const inspection = await container.inspections.getById(id); // 404 if missing
    const [docs, vehicle, rental, performedByName] = await Promise.all([
      container.documents.listByOwner("INSPECTION", id),
      container.vehicles.getById(inspection.vehicleId),
      inspection.rentalId ? container.rentals.getById(inspection.rentalId) : null,
      actorName({
        userId: inspection.performedByUserId,
        customerId: inspection.performedByCustomerId,
      }),
    ]);
    const docById = new Map(docs.map((d) => [d.id, d]));
    const items = [...inspection.items].sort((a, b) => a.position - b.position);

    return NextResponse.json(await withSignatures({
      id: inspection.id,
      type: inspection.type,
      performedBy: inspection.performedBy,
      performedByUserId: inspection.performedByUserId,
      performedByCustomerId: inspection.performedByCustomerId,
      mileage: inspection.mileage,
      notes: inspection.notes,
      createdAt: inspection.createdAt,
      performedByName,
      vehicleId: inspection.vehicleId,
      rentalId: inspection.rentalId,
      vehicle: {
        id: vehicle.id,
        plate: vehicle.plate,
        label: `${vehicle.brand.name} ${vehicle.model.name}`,
      },
      rental: rental
        ? {
            id: rental.id,
            code: rental.code,
            customer: { id: rental.customer.id, name: rental.customer.name },
          }
        : null,
      photos: items
        .filter((i) => i.kind === "PHOTO")
        .map((i) => {
          const doc = i.documentId ? docById.get(i.documentId) : undefined;
          return {
            key: i.key,
            label: i.label,
            document: doc ? toDocumentDto(doc) : null,
          };
        }),
      checks: items
        .filter((i) => i.kind === "CHECK")
        .map((i) => ({
          key: i.key,
          label: i.label,
          ok: i.boolValue,
          note: i.textValue,
        })),
    }));
  },
);

/** DELETE /api/v1/inspections/:id → 204 (its photos go with it). */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.inspections.delete(id); // 404
    return new Response(null, { status: 204 });
  },
);
