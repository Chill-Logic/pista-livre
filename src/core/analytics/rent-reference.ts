/**
 * The weekly rent a vehicle is worth, for seeding the projections. The price
 * lives on the rentals (never on the vehicle): its own, else the latest one of
 * a similar vehicle that was rented. Pure: gets the rows already fetched.
 */
import { toWeeklyRate, type RentalStatus } from "../rentals/rental.entity";
import type { RatePeriod } from "../vehicles/vehicle.entity";

/** A draft or a deal that didn't go ahead never set a price. */
const NON_PRICING: RentalStatus[] = ["DRAFT", "CANCELLED", "WITHDRAWN"];

export interface RentReferenceVehicle {
  id: string;
  modelId: string;
  year: number;
  categoryId: string;
}

export interface RentReferenceRental {
  vehicleId: string;
  status: RentalStatus;
  startDate: Date;
  rate: number;
  ratePeriod: RatePeriod;
}

/** Where the value came from, from the most to the least specific. */
export type RentReferenceSource =
  | "active"
  | "last"
  | "same_model_year"
  | "same_model"
  | "same_category";

export interface RentReference {
  weeklyRent: number;
  source: RentReferenceSource;
}

/**
 * Per vehicle: its ACTIVE rental; else its latest one; else the latest rental
 * of a vehicle of the same model + year, then the same model, then the same
 * category. No rental anywhere = absent (the operator types it).
 */
export function rentReferences(
  vehicles: RentReferenceVehicle[],
  rentals: RentReferenceRental[],
): Map<string, RentReference> {
  const byId = new Map(vehicles.map((v) => [v.id, v]));
  // Latest first: the first match of each rule is the most recent price.
  const priced = rentals
    .filter((r) => !NON_PRICING.includes(r.status) && r.rate > 0 && byId.has(r.vehicleId))
    .sort((a, b) => b.startDate.getTime() - a.startDate.getTime());
  const weekly = (r: RentReferenceRental) => toWeeklyRate(r.rate, r.ratePeriod);

  const result = new Map<string, RentReference>();
  for (const vehicle of vehicles) {
    const others = (same: (other: RentReferenceVehicle) => boolean) =>
      priced.find((r) => r.vehicleId !== vehicle.id && same(byId.get(r.vehicleId)!));
    const candidates: [RentReferenceSource, RentReferenceRental | undefined][] = [
      ["active", priced.find((r) => r.vehicleId === vehicle.id && r.status === "ACTIVE")],
      ["last", priced.find((r) => r.vehicleId === vehicle.id)],
      ["same_model_year", others((o) => o.modelId === vehicle.modelId && o.year === vehicle.year)],
      ["same_model", others((o) => o.modelId === vehicle.modelId)],
      ["same_category", others((o) => o.categoryId === vehicle.categoryId)],
    ];
    const hit = candidates.find(([, rental]) => rental);
    if (hit) result.set(vehicle.id, { weeklyRent: weekly(hit[1]!), source: hit[0] });
  }
  return result;
}
