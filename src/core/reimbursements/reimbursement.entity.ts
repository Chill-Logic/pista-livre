export const REIMBURSEMENT_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "PAID",
  "FAILED",
] as const;

export type ReimbursementStatus = (typeof REIMBURSEMENT_STATUSES)[number];

/** Destination pix key kinds. Mirrors Asaas pixAddressKeyType (EVP = aleatória). */
export const PIX_KEY_TYPES = ["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"] as const;

export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

/**
 * A reimbursement request (pix out) as the domain sees it. `amount` is a plain
 * number. The customer requests it; staff approves (fires a transfer) or rejects.
 */
export interface ReimbursementRequest {
  id: string;
  customerId: string;
  rentalId: string | null;
  /** Maintenance that originated it (locked amount = its cost); null = ad-hoc. */
  maintenanceId: string | null;
  /** Wallet method chosen + snapshot of the validated pix owner. */
  walletMethodId: string | null;
  pixOwnerName: string | null;
  amount: number;
  reason: string;
  pixKey: string;
  pixKeyType: PixKeyType;
  status: ReimbursementStatus;
  staffNote: string | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  transferId: string | null;
  createdAt: Date;
  /** Enriched (read side): customer name + rental code, for the staff list. */
  customerName?: string;
  rentalCode?: string | null;
}

/**
 * What the staff can flag as missing when rejecting a refund — a fixed checklist
 * (no DB needed) so the customer knows exactly what to fix before re-requesting.
 * The chosen items get composed into the rejection note (staffNote).
 */
export const REIMBURSEMENT_MISSING_ITEMS = [
  { code: "RECIBO", label: "Recibo" },
  { code: "NOTA_FISCAL", label: "Nota fiscal" },
  { code: "COMPROVANTE", label: "Comprovante de pagamento" },
  { code: "ORCAMENTO", label: "Orçamento" },
  { code: "FOTO", label: "Foto do serviço/peça" },
  { code: "VALOR", label: "Valor não confere com o comprovante" },
] as const;

export type ReimbursementMissingItem =
  (typeof REIMBURSEMENT_MISSING_ITEMS)[number]["code"];

/** Labels for a set of missing-item codes, in the canonical order. */
export function missingItemLabels(codes: string[]): string[] {
  return REIMBURSEMENT_MISSING_ITEMS.filter((i) => codes.includes(i.code)).map(
    (i) => i.label,
  );
}

/** Only PENDING requests can be approved/rejected. */
export function isReviewable(status: ReimbursementStatus): boolean {
  return status === "PENDING";
}

/**
 * Translate an Asaas transfer status into our ReimbursementStatus. A transfer
 * that is still processing (PENDING/BANK_PROCESSING) keeps the request APPROVED;
 * DONE settles it as PAID; failure/cancellation as FAILED.
 */
export function mapTransferStatus(raw: string): ReimbursementStatus {
  switch (raw.toUpperCase()) {
    case "DONE":
      return "PAID";
    case "FAILED":
    case "CANCELLED":
    case "CANCELED":
    case "BLOCKED":
      return "FAILED";
    default:
      // PENDING / BANK_PROCESSING / SCHEDULED / …
      return "APPROVED";
  }
}
