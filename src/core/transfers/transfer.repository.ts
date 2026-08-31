import type { PixKeyType } from "../reimbursements/reimbursement.entity";
import type {
  Transfer,
  TransferPurpose,
  TransferSourceAccount,
  TransferStatus,
} from "./transfer.entity";

export interface CreateTransferData {
  sourceAccount: TransferSourceAccount;
  purpose: TransferPurpose;
  amount: number;
  pixKey: string;
  pixKeyType: PixKeyType;
  pixOwnerName: string | null;
  description: string;
  customerId: string | null;
  reimbursementRequestId?: string | null;
  status: TransferStatus;
  createdByUserId: string | null;
}

export interface UpdateTransferData {
  status?: TransferStatus;
  externalTransferId?: string | null;
  endToEnd?: string | null;
}

/** A recently-used destination (livro de destinos), for reuse in the form. */
export interface TransferDestination {
  pixKey: string;
  pixKeyType: PixKeyType;
  ownerName: string | null;
}

export interface TransferRepository {
  create(data: CreateTransferData): Promise<Transfer>;
  findById(id: string): Promise<Transfer | null>;
  findByExternalId(externalTransferId: string): Promise<Transfer | null>;
  /** All transfers, newest first, enriched with customerName. */
  listAll(): Promise<Transfer[]>;
  update(id: string, data: UpdateTransferData): Promise<Transfer>;
  /** Distinct recent destinations (most recent first), for the "livro de destinos". */
  recentDestinations(limit?: number): Promise<TransferDestination[]>;
}
