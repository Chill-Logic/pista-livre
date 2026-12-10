/**
 * What we send as the provider's `externalReference` of a charge, so a charge
 * can always be traced back to OUR row (and its rental) — even when our side
 * never heard the provider's answer (timeout) or the row came from the panel.
 *
 * Formats (old ones still read):
 * - `<rentalId>|pay:<paymentId>` — emitted by us for a rental;
 * - `pay:<paymentId>` — emitted by us, stand-alone (avulsa);
 * - `<rentalId>` — before this format, or linked by hand ("Vincular");
 * - `plink:<linkId>` — the card charge of a payment link (not rent).
 */
const PAYMENT = "pay:";
const LINK = "plink:";

export function chargeReference(rentalId: string | null, paymentId: string): string {
  return rentalId ? `${rentalId}|${PAYMENT}${paymentId}` : `${PAYMENT}${paymentId}`;
}

export interface ParsedChargeReference {
  rentalId: string | null;
  paymentId: string | null;
  linkId: string | null;
}

export function parseChargeReference(ref: string | null | undefined): ParsedChargeReference {
  const out: ParsedChargeReference = { rentalId: null, paymentId: null, linkId: null };
  for (const part of (ref ?? "").split("|").map((p) => p.trim()).filter(Boolean)) {
    if (part.startsWith(PAYMENT)) out.paymentId = part.slice(PAYMENT.length) || null;
    else if (part.startsWith(LINK)) out.linkId = part.slice(LINK.length) || null;
    else out.rentalId = part;
  }
  return out;
}

/** The rental a provider charge belongs to, by its externalReference (null = none). */
export function rentalIdOfReference(ref: string | null | undefined): string | null {
  return parseChargeReference(ref).rentalId;
}
