import type { Vehicle } from "@/core/vehicles/vehicle.entity";
import { container } from "@/infra/container";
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
