import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { actorName } from "@/app/api/v1/actor";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** GET /api/v1/maintenances/:id → the record + vehicle/rental refs + attachments. */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const m = await container.maintenances.getById(id); // 404 if missing

    const [vehicle, rental, documents, performedByName] = await Promise.all([
      container.vehicles.getById(m.vehicleId),
      m.rentalId ? container.rentals.getById(m.rentalId) : null,
      container.documents.listByOwner("MAINTENANCE", id),
      actorName({ userId: m.performedByUserId, customerId: m.performedByCustomerId }),
    ]);

    return NextResponse.json({
      id: m.id,
      type: m.type,
      performedAt: m.performedAt,
      services: m.services,
      serviceDetails: m.serviceDetails,
      mileage: m.mileage,
      cost: m.cost,
      provider: m.provider,
      description: m.description,
      performedByUserId: m.performedByUserId,
      performedByCustomerId: m.performedByCustomerId,
      registeredBy: m.performedByCustomerId ? "CUSTOMER" : "STAFF",
      performedByName,
      createdAt: m.createdAt,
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
      documents: documents.map(toDocumentDto),
    });
  },
);
