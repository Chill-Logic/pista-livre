import type { RentalStatus } from "./rental.entity";

/**
 * Named sets of rental statuses — ONE place for "which rentals count as
 * live", instead of a hand-written list in each module (search, conciliation,
 * Asaas notices, auto-link…). The sets differ on purpose; pick by meaning.
 */

/** Before the signature: the deal is being closed. */
export const CONTRACTING_RENTAL_STATUSES: readonly RentalStatus[] = ["RESERVED", "CONTRACT_PENDING"];

/** Signed, vehicle not picked up yet: held for this customer. */
export const SIGNED_BEFORE_HANDOVER_STATUSES: readonly RentalStatus[] = [
  "SIGNED",
  "AWAITING_CAUTION",
  "AWAITING_DELIVERY",
];

/** Signed onwards: the deal is closed (the vehicle may not be out yet). Caução auto-billing runs here. */
export const COMMITTED_RENTAL_STATUSES: readonly RentalStatus[] = [...SIGNED_BEFORE_HANDOVER_STATUSES, "ACTIVE"];

/**
 * LIVE: holds its vehicle and may still receive money — from the first step
 * after the draft until the return. Nobody else can rent the vehicle; a pix
 * may be for it; the Asaas notices apply. (Was `OPEN_RENTAL_STATUSES`.)
 */
export const LIVE_RENTAL_STATUSES: readonly RentalStatus[] = [
  ...CONTRACTING_RENTAL_STATUSES,
  ...COMMITTED_RENTAL_STATUSES,
];
/** @deprecated same set as LIVE_RENTAL_STATUSES (kept for the existing imports). */
export const OPEN_RENTAL_STATUSES = LIVE_RENTAL_STATUSES;

/** Live but not running yet (before the handover) — the search ranks them under ACTIVE. */
export const PRE_HANDOVER_RENTAL_STATUSES: readonly RentalStatus[] = [
  ...CONTRACTING_RENTAL_STATUSES,
  ...SIGNED_BEFORE_HANDOVER_STATUSES,
];

/** Over: the vehicle is free again. */
export const CLOSED_RENTAL_STATUSES: readonly RentalStatus[] = ["RETURNED", "CANCELLED", "WITHDRAWN"];

/** Ended normally: the last payments (a debt being paid off) may still arrive. */
export const ENDED_RENTAL_STATUSES: readonly RentalStatus[] = ["RETURNED"];

/**
 * REAL: the operation committed to the customer at some point (live or
 * returned) — not a draft, not given up. The customer must exist at the Asaas.
 */
export const REAL_RENTAL_STATUSES: readonly RentalStatus[] = [...LIVE_RENTAL_STATUSES, ...ENDED_RENTAL_STATUSES];

export const isLiveRental = (status: string): boolean => (LIVE_RENTAL_STATUSES as readonly string[]).includes(status);
export const isPreHandoverRental = (status: string): boolean =>
  (PRE_HANDOVER_RENTAL_STATUSES as readonly string[]).includes(status);
export const isRealRental = (status: string): boolean => (REAL_RENTAL_STATUSES as readonly string[]).includes(status);
