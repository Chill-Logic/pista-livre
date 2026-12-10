import type { VehicleStatus } from "../vehicles/vehicle.entity";
import type { RentalStatus } from "./rental.entity";

import {
  CLOSED_RENTAL_STATUSES,
  CONTRACTING_RENTAL_STATUSES,
  SIGNED_BEFORE_HANDOVER_STATUSES,
} from "./rental-status-sets";

export {
  COMMITTED_RENTAL_STATUSES,
  CONTRACTING_RENTAL_STATUSES,
  OPEN_RENTAL_STATUSES,
} from "./rental-status-sets";

/** Statuses the rental flow moves; a vehicle in maintenance or inactive is left alone. */
export const RENTAL_DRIVEN_VEHICLE_STATUSES: readonly VehicleStatus[] = [
  "AVAILABLE",
  "IN_CONTRACTING",
  "RESERVED",
  "RENTED",
];

/**
 * The vehicle's status a rental implies (owner's rule, 2026-11-12):
 * - draft: none (it's still a proposal);
 * - before the signature, nothing paid: "Em contratação";
 * - before the signature, something paid (part or all of the caução…): "Reservado";
 * - signed but not picked up: "Reservado" (owner's rule, 2026-11-15: rent and
 *   "Alugado" start at the handover, not at the signature);
 * - handed over (active): "Alugado";
 * - returned, cancelled or withdrawn: "Disponível".
 */
export function vehicleStatusForRental(status: RentalStatus, hasPayment: boolean): VehicleStatus | null {
  if (CONTRACTING_RENTAL_STATUSES.includes(status)) return hasPayment ? "RESERVED" : "IN_CONTRACTING";
  if (SIGNED_BEFORE_HANDOVER_STATUSES.includes(status)) return "RESERVED";
  if (status === "ACTIVE") return "RENTED";
  if (CLOSED_RENTAL_STATUSES.includes(status)) return "AVAILABLE";
  return null;
}
