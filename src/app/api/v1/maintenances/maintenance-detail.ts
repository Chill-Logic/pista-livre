import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { actorName } from "@/app/api/v1/actor";
import { toDocumentDto } from "@/app/api/v1/document-dto";

/** The maintenance detail shape (GET, and the answer of POST/PUT). */
export async function maintenanceDetail(id: string) {
  const m = await container.maintenances.getById(id); // 404 if missing

  const [vehicle, rental, documents, performedByName, debts, vehicleRentals] = await Promise.all([
    container.vehicles.getById(m.vehicleId),
    m.rentalId ? container.rentals.getById(m.rentalId) : null,
    container.documents.listByOwner("MAINTENANCE", id),
    actorName({ userId: m.performedByUserId, customerId: m.performedByCustomerId }),
    prisma.customerDebt.findMany({
      where: { maintenanceId: id },
      select: { id: true, origin: true, amount: true, incurredAt: true, customer: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.rental.findMany({
      where: { vehicleId: m.vehicleId },
      select: { id: true, code: true, status: true, startDate: true, endDate: true, customer: { select: { id: true, name: true } } },
      orderBy: { startDate: "desc" },
      take: 50,
    }),
  ]);

  return {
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
    paidBy: m.paidBy,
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
    /** The vehicle's rentals: what the edit may link this maintenance to. */
    rentalOptions: vehicleRentals,
    /** Debts launched to a customer from this maintenance (cost passed on). */
    customerDebts: debts.map((d) => ({
      id: d.id,
      origin: d.origin,
      amount: d.amount.toNumber(),
      incurredAt: d.incurredAt,
      customer: d.customer,
    })),
  };
}
