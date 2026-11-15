import type { VehicleStatus } from "../vehicles/vehicle.entity";
import type { RentalStatus } from "./rental.entity";

/** Before the signature: the deal is being closed. */
export const CONTRACTING_RENTAL_STATUSES: readonly RentalStatus[] = ["RESERVED", "CONTRACT_PENDING"];
/** Signed, vehicle not picked up yet: held for this customer. */
const SIGNED_BEFORE_HANDOVER: readonly RentalStatus[] = [
  "SIGNED",
  "AWAITING_CAUTION",
  "AWAITING_DELIVERY",
];
/** Signed onwards: the deal is closed (the vehicle may not be out yet). */
export const COMMITTED_RENTAL_STATUSES: readonly RentalStatus[] = [
  ...SIGNED_BEFORE_HANDOVER,
  "ACTIVE",
];
/** A rental that holds its vehicle: nobody else can rent it meanwhile. */
export const OPEN_RENTAL_STATUSES: readonly RentalStatus[] = [
  ...CONTRACTING_RENTAL_STATUSES,
  ...COMMITTED_RENTAL_STATUSES,
];
/** Over: the vehicle is free again. */
const CLOSED_RENTAL_STATUSES: readonly RentalStatus[] = ["RETURNED", "CANCELLED", "WITHDRAWN"];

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
  if (SIGNED_BEFORE_HANDOVER.includes(status)) return "RESERVED";
  if (status === "ACTIVE") return "RENTED";
  if (CLOSED_RENTAL_STATUSES.includes(status)) return "AVAILABLE";
  return null;
}
