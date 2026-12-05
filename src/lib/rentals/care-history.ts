import { MAINTENANCE_REQUEST_KIND_LABELS } from "@/core/maintenance-requests/maintenance-request.entity";
import { OIL_CHANGE_INTERVAL_KM, isOilChange, oilSummary } from "@/core/rentals/care-history";
import type { Rental } from "@/core/rentals/rental.entity";
import { MAINTENANCE_RULE_LABELS } from "@/core/rentals/rental.entity";
import { container } from "@/infra/container";

/**
 * The rental's care history (05/12/2026): the oil changes with the km between
 * them, the other maintenances and the maintenance requests, oldest first —
 * what the team looks at at the end of a fidelity contract ("cuidou bem?").
 * Same data for the staff screen, the portal ("Trocas de óleo") and Livrinho.
 */
export async function careHistory(rental: Pick<Rental, "id" | "maintenanceRule">) {
  const [maintenances, inspections, requests] = await Promise.all([
    container.maintenances.listByRental(rental.id),
    container.inspections.listByRental(rental.id),
    container.maintenanceRequests.list({ rentalId: rental.id }),
  ]);
  const oil = oilSummary(maintenances, [
    ...inspections.map((i) => ({ mileage: i.mileage, at: i.createdAt })),
    ...requests.map((r) => ({ mileage: r.mileage, at: r.createdAt })),
  ]);
  return {
    rule: rental.maintenanceRule,
    ruleLabel: MAINTENANCE_RULE_LABELS[rental.maintenanceRule],
    oilIntervalKm: OIL_CHANGE_INTERVAL_KM,
    oil,
    /** The other maintenances (not oil changes), oldest first. */
    maintenances: maintenances
      .filter((m) => !isOilChange(m))
      .sort((a, b) => a.performedAt.getTime() - b.performedAt.getTime())
      .map((m) => ({
        id: m.id,
        type: m.type,
        performedAt: m.performedAt,
        mileage: m.mileage,
        services: m.services,
        byCustomer: Boolean(m.performedByCustomerId),
        description: m.description,
      })),
    requests: [...requests]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        kindLabel: r.kind ? MAINTENANCE_REQUEST_KIND_LABELS[r.kind] : null,
        status: r.status,
        description: r.description,
        mileage: r.mileage,
        createdAt: r.createdAt,
        resolvedAt: r.resolvedAt,
      })),
  };
}
