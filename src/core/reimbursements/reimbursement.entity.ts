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
  /** Km do painel no pedido (null = pedido de antes da regra). */
  mileage: number | null;
  amount: number;
  reason: string;
  pixKey: string;
  pixKeyType: PixKeyType;
  status: ReimbursementStatus;
  staffNote: string | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  transferId: string | null;
  /** Approved (no money moves): who/when + the required link — a maintenance or why it isn't one. */
  approvedAt: Date | null;
  approvedByUserId: string | null;
  notMaintenanceReason: string | null;
  /** Paid outside the system (recorded by staff): when, how much, note. */
  paidAt: Date | null;
  paidAmount: number | null;
  paidNote: string | null;
  /** When the customer was told on WhatsApp (null = not yet). */
  notifiedAt: Date | null;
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

/**
 * The rejection note the customer reads: "Faltou: Recibo, Nota fiscal — <note>".
 * Empty when nothing was given (the caller refuses it).
 */
export function composeRejectionNote(missing: string[], note: string): string {
  const labels = missingItemLabels(missing);
  const parts: string[] = [];
  if (labels.length) parts.push(`Faltou: ${labels.join(", ")}`);
  if (note.trim()) parts.push(note.trim());
  return parts.join(" — ");
}

/** Only PENDING requests can be approved. */
export function isReviewable(status: ReimbursementStatus): boolean {
  return status === "PENDING";
}

/**
 * Approved here and waiting for the pix sent by hand (Asaas/bank). The legacy
 * APPROVED with a transferId is a provider transfer still processing.
 */
export function isAwaitingPayment(r: Pick<ReimbursementRequest, "status" | "transferId">): boolean {
  return r.status === "APPROVED" && !r.transferId;
}

/** Rejectable: still under analysis, or approved and not paid yet. */
export function isRejectable(r: Pick<ReimbursementRequest, "status" | "transferId">): boolean {
  return r.status === "PENDING" || isAwaitingPayment(r);
}

/** Can be recorded as paid outside: approved (waiting) or a failed legacy transfer. */
export function isPayable(r: Pick<ReimbursementRequest, "status" | "transferId">): boolean {
  return isAwaitingPayment(r) || r.status === "FAILED";
}

/**
 * Translate a provider transfer status into our ReimbursementStatus, covering
 * both Asaas (DONE/FAILED/…) and Banco Inter (pix payment `tipoRetorno` +
 * settlement statuses). A transfer still processing keeps the request APPROVED;
 * a settled one becomes PAID; a failure/cancellation becomes FAILED.
 */
export function mapTransferStatus(raw: string): ReimbursementStatus {
  switch (raw.toUpperCase()) {
    // Settled (paid out).
    case "DONE": // Asaas
    case "PAGO": // Inter (transacaoPix.status)
    case "PIX_PAGO": // Inter (historico)
    case "REALIZADO":
    case "PIX_ENVIADO":
    case "ENVIADO":
    case "EFETIVADO":
      return "PAID";
    // Failed / cancelled / rejected.
    case "FAILED": // Asaas
    case "CANCELLED":
    case "CANCELED":
    case "BLOCKED":
    case "NAO_REALIZADO": // Inter
    case "PIX_CANCELADO":
    case "CANCELADO":
    case "FALHA":
    case "REJEITADO":
    case "ERRO":
      return "FAILED";
    default:
      // Still processing — Asaas PENDING/BANK_PROCESSING/SCHEDULED; Inter
      // PROCESSADO/APROVADO/REQUER_APROVACAO/AGUARDANDO/EM_PROCESSAMENTO.
      return "APPROVED";
  }
}
