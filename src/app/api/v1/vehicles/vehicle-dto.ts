import type { Vehicle } from "@/core/vehicles/vehicle.entity";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { pickLatestMileage } from "@/lib/maintenance-view";

/** Active rental as the SPA shows it on a vehicle (list row and detail). */
export interface VehicleActiveRentalDto {
  id: string;
  code: string;
  customer: { id: string; name: string };
}

// `mileage` still exists on the row but is dead (km comes from
// inspections/maintenances) — kept out of the API. `rate`/`ratePeriod` aren't
// read at all: the price lives on the Rental.
export function toVehicleDto({ mileage, ...vehicle }: Vehicle) {
  void mileage;
  return vehicle;
}

/** Odometer = latest km reading across vistorias and manutenções (as the ficha). */
export async function currentMileageOf(vehicleId: string): Promise<number | null> {
  const [inspection, maintenance] = await Promise.all([
    container.inspections.latestMileageReading(vehicleId),
    container.maintenances.latestMileageReading(vehicleId),
  ]);
  return pickLatestMileage(inspection, maintenance);
}

/**
 * km the customer typed on a request still OPEN (reimbursement PENDING,
 * maintenance request OPEN): not checked by anyone yet, so it never becomes
 * the vehicle's km — the Frota shows it apart, as "informado, não conferido".
 * It turns into the km when the request becomes a maintenance.
 */
export interface ReportedMileageDto {
  mileage: number;
  at: string;
  source: "REIMBURSEMENT" | "MAINTENANCE_REQUEST";
}

/** vehicleId → the newest km informed on an open request, only when above the confirmed one. */
export async function reportedMileageByVehicle(
  vehicleIds: string[],
  confirmed: Map<string, number | null>,
): Promise<Map<string, ReportedMileageDto>> {
  const out = new Map<string, ReportedMileageDto>();
  if (!vehicleIds.length) return out;
  const [reimbursements, requests] = await Promise.all([
    prisma.reimbursementRequest.findMany({
      where: { status: "PENDING", mileage: { not: null }, rental: { vehicleId: { in: vehicleIds } } },
      select: { mileage: true, createdAt: true, rental: { select: { vehicleId: true } } },
    }),
    prisma.maintenanceRequest.findMany({
      where: { status: "OPEN", mileage: { not: null }, vehicleId: { in: vehicleIds } },
      select: { mileage: true, createdAt: true, vehicleId: true },
    }),
  ]);
  const readings = [
    ...reimbursements.map((r) => ({ vehicleId: r.rental!.vehicleId, mileage: r.mileage!, at: r.createdAt, source: "REIMBURSEMENT" as const })),
    ...requests.map((r) => ({ vehicleId: r.vehicleId, mileage: r.mileage!, at: r.createdAt, source: "MAINTENANCE_REQUEST" as const })),
  ];
  for (const r of readings) {
    const known = confirmed.get(r.vehicleId) ?? null;
    if (known !== null && r.mileage <= known) continue;
    const best = out.get(r.vehicleId);
    if (!best || r.at.toISOString() > best.at) out.set(r.vehicleId, { mileage: r.mileage, at: r.at.toISOString(), source: r.source });
  }
  return out;
}

/** vehicleId → its ACTIVE rental, in one query for the whole page. */
export async function activeRentalsByVehicle(
  vehicleIds: string[],
): Promise<Map<string, VehicleActiveRentalDto>> {
  const map = new Map<string, VehicleActiveRentalDto>();
  if (vehicleIds.length === 0) return map;
  const actives = await container.rentals.activeByVehicleIds(vehicleIds);
  for (const r of actives) {
    if (map.has(r.vehicle.id)) continue;
    map.set(r.vehicle.id, {
      id: r.id,
      code: r.code,
      customer: { id: r.customer.id, name: r.customer.name },
    });
  }
  return map;
}
