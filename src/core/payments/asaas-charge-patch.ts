import type { AsaasChargeRef } from "../ports/payment-read.port";
import { chargePrincipal, mapAsaasStatus, type PaymentStatus } from "./payment.entity";

/**
 * A charge as the provider reports it — from a webhook payload or from the
 * charge listing (backfill). Both sources are normalized to this shape by the
 * adapter so ONE function decides what they change in our row.
 */
export interface ProviderChargeSnapshot {
  status: string;
  /** Current value. Once settled: what was received (may differ from the original). */
  value?: number | null;
  /** The original value, when the provider overwrote `value` (received for a different amount). */
  originalValue?: number | null;
  /** Fine + interest the provider added (settled late). */
  interestValue?: number | null;
  dueDate?: string | null;
  netValue?: number | null;
  /** When the money was credited. */
  paymentDate?: string | null;
  /** When the customer paid (boleto/pix before it is credited). */
  clientPaymentDate?: string | null;
  /** When a card payment was confirmed. */
  confirmedDate?: string | null;
  invoiceUrl?: string | null;
  /** Fine as % of the charge (null = none/unknown). */
  finePercent?: number | null;
  /** Monthly interest % (null = none/unknown). */
  interestPercent?: number | null;
}

/** What a provider snapshot changes in our Payment row (undefined = leave as is). */
export interface PaymentPatch {
  status: PaymentStatus;
  amount?: number;
  dueDate?: Date;
  invoiceUrl?: string;
  paidValue?: number;
  netValue?: number;
  paidAt?: Date;
  finePercent?: number;
  interestPercent?: number;
}

const isSettled = (s: PaymentStatus) => s === "RECEIVED" || s === "CONFIRMED";
const round2 = (n: number) => Math.round(n * 100) / 100;

/** When the charge was paid: credited, else paid by the customer, else confirmed. null = unknown. */
export function providerPaidOn(c: ProviderChargeSnapshot): Date | null {
  const raw = c.paymentDate ?? c.clientPaymentDate ?? c.confirmedDate ?? null;
  return raw ? new Date(raw) : null;
}

/**
 * The patch a provider snapshot applies to OUR charge — used by the webhook
 * and by the backfill alike, so the two never disagree:
 * - settled: record what/when was paid and keep the ORIGINAL amount/dueDate
 *   (they feed inadimplência: paidValue vs amount, paidAt vs dueDate). No
 *   payment date reported = keep what we have (never "now").
 * - open: the provider may have edited the value/vencimento → follow it
 *   (principal, never a mutated `value`).
 * - fine/interest: the percents configured at the provider, when it reports
 *   them (they are what it will charge).
 */
export function asaasChargeToPaymentPatch(c: ProviderChargeSnapshot): PaymentPatch {
  const status = mapAsaasStatus(c.status);
  const patch: PaymentPatch = { status };
  if (c.invoiceUrl) patch.invoiceUrl = c.invoiceUrl;
  if (c.finePercent != null) patch.finePercent = c.finePercent;
  if (c.interestPercent != null) patch.interestPercent = c.interestPercent;
  if (isSettled(status)) {
    if (c.value != null) patch.paidValue = c.value;
    if (c.netValue != null) patch.netValue = c.netValue;
    const paidAt = providerPaidOn(c);
    if (paidAt) patch.paidAt = paidAt;
  } else {
    if (c.value != null) patch.amount = chargePrincipal({ value: c.value, originalValue: c.originalValue });
    if (c.dueDate) patch.dueDate = new Date(c.dueDate);
  }
  return patch;
}

/**
 * The original value of a provider charge we are importing (no local row
 * yet). Settled late, `value` already carries the fine/interest; received for
 * a different amount, `originalValue` keeps the original.
 */
export function importedChargePrincipal(c: ProviderChargeSnapshot): number {
  const value = c.value ?? 0;
  if (!isSettled(mapAsaasStatus(c.status))) return chargePrincipal({ value, originalValue: c.originalValue });
  if (c.originalValue != null) return c.originalValue;
  return round2(value - (c.interestValue && c.interestValue > 0 ? c.interestValue : 0));
}

/** A listed provider charge (read port) as a snapshot. */
export function snapshotOfChargeRef(c: AsaasChargeRef): ProviderChargeSnapshot {
  return {
    status: c.status,
    value: c.value,
    originalValue: c.originalValue,
    interestValue: c.interestValue,
    dueDate: c.dueDate,
    netValue: c.netValue,
    paymentDate: c.paidDate,
    clientPaymentDate: c.clientPaymentDate ?? null,
    confirmedDate: c.confirmedDate ?? null,
    invoiceUrl: c.invoiceUrl,
    finePercent: c.finePercent,
    interestPercent: c.interestPercent,
  };
}
