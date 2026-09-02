import type { PaymentMethod } from "../ports/payment-gateway.port";
import type { PixQrCode } from "../ports/payment-read.port";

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
  /**
   * Transient (read-through): accrued fine + interest (multa/juros) for an
   * overdue charge, pulled live from the provider. `amount` stays the original
   * principal; the amount due today is `amount + interestValue`.
   */
  interestValue?: number | null;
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
