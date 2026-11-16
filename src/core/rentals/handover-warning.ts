import { calendarPartsInBrasilia } from "../shared/date";
import type { RentalStatus } from "./rental.entity";

const CLOSED: readonly RentalStatus[] = ["RETURNED", "CANCELLED", "WITHDRAWN"];

/**
 * The vehicle left before the contract was signed: either it is still not
 * signed (UNSIGNED), or the handover date is earlier than the signature day
 * (BEFORE_SIGNATURE). Allowed — it happens — but the rental carries a warning
 * until it is over (owner's rule, 2026-11-15). `signedOn` = the signature as
 * a calendar day in Brasília (YYYY-MM-DD).
 */
export type HandoverWarning =
  | { kind: "UNSIGNED"; handoverOn: string }
  | { kind: "BEFORE_SIGNATURE"; handoverOn: string; signedOn: string };

export function handoverWarning(input: {
  status: RentalStatus;
  /** MANUAL (retroactive): the contract lives as an attached PDF, never warned. */
  source?: "SYSTEM" | "MANUAL";
  handoverAt: Date | null;
  /** Earliest signature of a contract of the rental; null = none signed. */
  signedAt: Date | null;
}): HandoverWarning | null {
  if (!input.handoverAt || CLOSED.includes(input.status) || input.source === "MANUAL") return null;
  const handoverOn = new Date(input.handoverAt).toISOString().slice(0, 10);
  if (!input.signedAt) return { kind: "UNSIGNED", handoverOn };
  const { year, month, day } = calendarPartsInBrasilia(new Date(input.signedAt));
  const signedOn = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return handoverOn < signedOn ? { kind: "BEFORE_SIGNATURE", handoverOn, signedOn } : null;
}
