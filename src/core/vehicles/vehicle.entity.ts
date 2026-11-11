import type { VehicleType } from "../vehicle-types/vehicle-type.entity";

export const VEHICLE_STATUSES = [
  "AVAILABLE",
  /** A rental before the signature, nothing paid yet (set by the rental flow). */
  "IN_CONTRACTING",
  /** A rental before the signature with something paid (part of the caução…). */
  "RESERVED",
  "RENTED",
  "MAINTENANCE",
  "INACTIVE",
] as const;

export type VehicleStatus = (typeof VEHICLE_STATUSES)[number];

export const RATE_PERIODS = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;

export type RatePeriod = (typeof RATE_PERIODS)[number];

/** Page size for the vehicles list (infinite scroll). */
export const VEHICLES_PAGE_SIZE = 12;

export interface VehicleCategoryRef {
  id: string;
  name: string;
  slug: string;
}

/** Framework-agnostic vehicle. Money is a plain number in the domain. */
export interface Vehicle {
  id: string;
  plate: string;
  /** Derived from the vehicle's category — kept here for convenient display. */
  type: VehicleType;
  /** Derived from the vehicle's model. */
  brand: { id: string; name: string };
  model: { id: string; name: string };
  year: number;
  category: VehicleCategoryRef;
  color: string | null;
  chassis: string;
  renavam: string;
  mileage: number;
  status: VehicleStatus;
  /** Titular: in whose name the document is (null = the company). */
  titleHolder: VehiclePartnerRef | null;
  /**
   * Owner: whose the vehicle is (null = the company). Investment: the company
   * holds the title, the investor owns it; management: the partner is both.
   */
  owner: VehiclePartnerRef | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface VehiclePartnerRef {
  partnerId: string;
  name: string;
}

/**
 * Which status transitions are legal. Encapsulating this here keeps the rule in
 * one place instead of scattered across controllers.
 */
const ALLOWED_TRANSITIONS: Record<VehicleStatus, VehicleStatus[]> = {
  AVAILABLE: ["IN_CONTRACTING", "RESERVED", "RENTED", "MAINTENANCE", "INACTIVE"],
  IN_CONTRACTING: ["AVAILABLE", "RESERVED", "RENTED", "MAINTENANCE"],
  RESERVED: ["AVAILABLE", "IN_CONTRACTING", "RENTED", "MAINTENANCE"],
  RENTED: ["AVAILABLE", "MAINTENANCE"],
  MAINTENANCE: ["AVAILABLE", "INACTIVE"],
  INACTIVE: ["AVAILABLE"],
};

export function canTransition(
  from: VehicleStatus,
  to: VehicleStatus,
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}
