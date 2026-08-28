export const PAYMENT_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "RECEIVED",
  "OVERDUE",
  "REFUNDED",
  "FAILED",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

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
