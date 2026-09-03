import type { PaymentMethod } from "../ports/payment-gateway.port";
import type { AsaasChargeRef, PixQrCode } from "../ports/payment-read.port";

export const PAYMENT_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "RECEIVED",
  "OVERDUE",
  "REFUNDED",
  "FAILED",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** What a charge is for. Mirrors the Prisma enum; kept in the domain too. */
export const PAYMENT_PURPOSES = [
  "CAUTION",
  "RENT",
  "FINE",
  "DAMAGES",
  "SETTLEMENT",
  "CLAIM",
  "OTHER",
] as const;

export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

/**
 * Default late fee (multa, % of the charge) and monthly interest (juros, % ao
 * mês) applied to EVERY generated charge. Editable per charge in the UI; the
 * automated flows (rent billing) fall back to these.
 */
export const DEFAULT_FINE_PERCENT = 10;
export const DEFAULT_INTEREST_PERCENT = 1;

/** A payment (charge) as the domain sees it. `amount` is a plain number. */
export interface Payment {
  id: string;
  rentalId: string | null;
  provider: string;
  externalId: string | null;
  externalReference: string | null;
  purpose: PaymentPurpose;
  label: string | null;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  dueDate: Date | null;
  invoiceUrl: string | null;
  customerId: string | null;
  finePercent: number | null;
  interestPercent: number | null;
  paidValue: number | null;
  netValue: number | null;
  paidAt: Date | null;
  createdAt: Date;
  /** Transient (read-through): pix QR for open charges, attached on read. */
  pix?: PixQrCode | null;
}

const DAY_MS = 86_400_000;

/**
 * Accrued fine + interest (multa/juros) a charge has picked up by `now`, from
 * the same config we send to the provider. Mirrors how Asaas charges an overdue
 * pix/boleto (the provider doesn't expose the running total for unpaid charges):
 * a one-time fine when overdue, plus monthly interest prorated per day late.
 * Returns 0 before the due date. Days are counted in UTC calendar terms —
 * dueDate is stored at UTC midnight and the server runs in UTC.
 */
export function accruedSurcharge(
  value: number,
  dueDate: Date | string | null,
  finePercent: number | null | undefined,
  interestMonthlyPercent: number | null | undefined,
  now: Date = new Date(),
): number {
  if (!dueDate) return 0;
  const due = new Date(dueDate);
  const dueUtc = Date.UTC(
    due.getUTCFullYear(),
    due.getUTCMonth(),
    due.getUTCDate(),
  );
  const nowUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const daysLate = Math.floor((nowUtc - dueUtc) / DAY_MS);
  if (daysLate <= 0) return 0;
  const fine = value * ((finePercent ?? 0) / 100);
  const interest =
    value * ((interestMonthlyPercent ?? 0) / 100) * (daysLate / 30);
  // Truncate (not round) the cents to mirror how Asaas accrues the surcharge —
  // matches the pix to the cent in the common case and never overstates what's
  // owed. Best-effort: the provider doesn't expose the running total for unpaid
  // charges, so this local accrual is what we show until interestValue is set.
  return Math.floor((fine + interest) * 100) / 100;
}

/**
 * Translate a provider-specific status string into our domain PaymentStatus.
 * Keeps provider vocabulary out of the rest of the system.
 */
export function mapAsaasStatus(raw: string): PaymentStatus {
  switch (raw.toUpperCase()) {
    case "CONFIRMED":
      return "CONFIRMED";
    case "RECEIVED":
    case "RECEIVED_IN_CASH":
      return "RECEIVED";
    case "OVERDUE":
      return "OVERDUE";
    case "REFUNDED":
    case "REFUND_REQUESTED":
      return "REFUNDED";
    case "PENDING":
    case "AWAITING_RISK_ANALYSIS":
      return "PENDING";
    default:
      return "FAILED";
  }
}

const isSettled = (s: PaymentStatus) => s === "RECEIVED" || s === "CONFIRMED";
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The three numbers a charge card shows, computed the same way regardless of the
 * data source (our Payment rows or the live Asaas charge), so the two screens
 * never diverge:
 * - `amount`: the headline — what's owed NOW (principal + accrued multa/juros)
 *   while open, or what was actually PAID once settled.
 * - `principal`: the original charge value.
 * - `surcharge`: the multa/juros portion (0 when none).
 *
 * Key subtlety: once a charge is paid late, Asaas moves the surcharge INTO the
 * paid total, so the paid amount already includes it — we must NOT add it again.
 */
export interface ChargeAmounts {
  amount: number;
  principal: number;
  surcharge: number;
  isPaid: boolean;
}

/** ChargeAmounts from one of our Payment rows (the DB / elo fino source). */
export function paymentAmounts(p: Payment, now: Date = new Date()): ChargeAmounts {
  if (isSettled(p.status)) {
    const paid = p.paidValue ?? p.amount;
    const surcharge = paid > p.amount ? round2(paid - p.amount) : 0;
    return { amount: paid, principal: p.amount, surcharge, isPaid: true };
  }
  const surcharge = accruedSurcharge(
    p.amount,
    p.dueDate,
    p.finePercent ?? DEFAULT_FINE_PERCENT,
    p.interestPercent ?? DEFAULT_INTEREST_PERCENT,
    now,
  );
  return {
    amount: round2(p.amount + surcharge),
    principal: p.amount,
    surcharge,
    isPaid: false,
  };
}

/** ChargeAmounts from a live Asaas charge (the read-through source). */
export function asaasChargeAmounts(
  c: AsaasChargeRef,
  now: Date = new Date(),
): ChargeAmounts {
  const providerSurcharge =
    c.interestValue && c.interestValue > 0 ? c.interestValue : 0;
  if (isSettled(mapAsaasStatus(c.status))) {
    // Paid: `c.value` is already the total paid (Asaas folded the surcharge in).
    return {
      amount: c.value,
      principal: round2(c.value - providerSurcharge),
      surcharge: providerSurcharge,
      isPaid: true,
    };
  }
  // Open: `c.value` is the principal; add the accrual (provider's when present,
  // otherwise computed from the charge's own fine/interest config).
  const surcharge =
    providerSurcharge > 0
      ? providerSurcharge
      : accruedSurcharge(c.value, c.dueDate, c.finePercent, c.interestPercent, now);
  return {
    amount: round2(c.value + surcharge),
    principal: c.value,
    surcharge,
    isPaid: false,
  };
}
