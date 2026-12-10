import type { PixQrCode } from "../ports/payment-read.port";
import { todayCalendarInBrasilia } from "../shared/date";
import { isPaymentOverdue } from "./overdue";
import type { ChargeAmounts } from "./payment.entity";

/**
 * How a charge reads on screen — one rule, computed by the server, so the
 * gestão, the portal and the customer's card never disagree (they each had
 * their own copy). Paid for less than due = "partial"; open and past its due
 * day in Brasília (or OVERDUE at the provider) = "overdue".
 */
export type ChargeSituation = "paid" | "partial" | "overdue" | "open";

export function chargeSituation(
  charge: { amounts: Pick<ChargeAmounts, "isPaid" | "shortfall">; status: string; dueDate: Date | string | null },
  now: Date = new Date(),
): ChargeSituation {
  if (charge.amounts.isPaid) return charge.amounts.shortfall > 0 ? "partial" : "paid";
  // Open whatever the status says (a paid status with amounts not paid is
  // not a thing; anything else open is PENDING/OVERDUE).
  const status = charge.status === "OVERDUE" ? "OVERDUE" : "PENDING";
  return isPaymentOverdue({ status, dueDate: charge.dueDate }, todayCalendarInBrasilia(now)) ? "overdue" : "open";
}

/**
 * A pix QR with whether it can still be paid (the invoice always can) and the
 * exact instant it lapses (ISO, with zone) — a screen left open flips at that
 * instant without reading the provider's zoneless time itself.
 */
export type PixView = PixQrCode & { expired: boolean; expiresAt: string | null };

/**
 * The provider's expiration is a Brasília wall-clock time ("2026-12-10
 * 23:59:59", no zone): read it as such, never as the server's UTC.
 */
export function pixExpiresAt(expirationDate: string | null): Date | null {
  if (!expirationDate) return null;
  const iso = expirationDate.trim().replace(" ", "T");
  const zoned = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}-03:00`;
  const at = new Date(zoned);
  return Number.isNaN(at.getTime()) ? null : at;
}

export function pixView(pix: PixQrCode | null | undefined, now: Date = new Date()): PixView | null {
  if (!pix) return null;
  const at = pixExpiresAt(pix.expirationDate);
  return { ...pix, expired: at != null && at.getTime() <= now.getTime(), expiresAt: at?.toISOString() ?? null };
}
