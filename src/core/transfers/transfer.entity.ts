import {
  mapTransferStatus,
  type PixKeyType,
} from "../reimbursements/reimbursement.entity";

/** From which of OUR accounts a platform-emitted pix-out left. */
export const TRANSFER_SOURCE_ACCOUNTS = ["INTER", "ASAAS", "C6"] as const;
export type TransferSourceAccount = (typeof TRANSFER_SOURCE_ACCOUNTS)[number];

export const TRANSFER_PURPOSES = ["ADHOC", "REIMBURSEMENT"] as const;
export type TransferPurpose = (typeof TRANSFER_PURPOSES)[number];

export const TRANSFER_STATUSES = ["PROCESSING", "DONE", "FAILED"] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

/**
 * A pix-out emitted by the platform (avulso ou reembolso). Our local record of
 * money we sent — carries OUR description so the accountant reads it (the bank's
 * statement only says "Pix enviado").
 */
export interface Transfer {
  id: string;
  companyId: string | null;
  sourceAccount: TransferSourceAccount;
  purpose: TransferPurpose;
  amount: number;
  pixKey: string;
  pixKeyType: PixKeyType;
  pixOwnerName: string | null;
  description: string;
  customerId: string | null;
  reimbursementRequestId: string | null;
  externalTransferId: string | null;
  endToEnd: string | null;
  status: TransferStatus;
  createdByUserId: string | null;
  createdAt: Date;
  /** Enriched (read side) for the staff list. */
  customerName?: string | null;
}

/** Only INTER executes pix-out via API today (Asaas = receive-only; C6 = no API). */
export const EXECUTABLE_SOURCE_ACCOUNTS: TransferSourceAccount[] = ["INTER"];

export function transferSourceLabel(a: TransferSourceAccount): string {
  return a === "INTER" ? "Banco Inter" : a === "ASAAS" ? "Asaas" : "C6";
}

/**
 * Map a provider transfer status to our TransferStatus, reusing the (single)
 * string vocabulary in mapTransferStatus so there's no drift between reimbursement
 * and transfer settlement.
 */
export function mapProviderTransferStatus(raw: string): TransferStatus {
  const s = mapTransferStatus(raw); // PAID | FAILED | APPROVED
  return s === "PAID" ? "DONE" : s === "FAILED" ? "FAILED" : "PROCESSING";
}
