import type {
  PixKeyType,
  ReimbursementRequest,
  ReimbursementStatus,
} from "./reimbursement.entity";

export interface CreateReimbursementData {
  customerId: string;
  rentalId: string | null;
  maintenanceId: string | null;
  walletMethodId: string | null;
  pixOwnerName: string | null;
  amount: number;
  mileage?: number | null;
  reason: string;
  pixKey: string;
  pixKeyType: PixKeyType;
}

/** Patch applied when staff reviews (approve/reject) or a webhook settles it. */
export interface UpdateReimbursementData {
  status?: ReimbursementStatus;
  staffNote?: string | null;
  reviewedByUserId?: string | null;
  reviewedAt?: Date | null;
  transferId?: string | null;
  approvedAt?: Date | null;
  approvedByUserId?: string | null;
  maintenanceId?: string | null;
  notMaintenanceReason?: string | null;
  /** Corrected destination key (staff may fix it at approval time). */
  pixKey?: string;
  pixKeyType?: PixKeyType;
  /** Paid outside the system (recorded by staff). */
  paidAt?: Date | null;
  paidAmount?: number | null;
  paidNote?: string | null;
}

/** Outbound port for reimbursement persistence. Services never touch Prisma. */
export interface ReimbursementRepository {
  /** Undo a request that couldn't be completed (e.g. its photo didn't store). */
  delete(id: string): Promise<void>;
  /** "Envio concluído": marks it once (true = this call did). */
  claimSubmitted(id: string): Promise<boolean>;
  /** Created before `cutoff` and never marked as sent (the client didn't say). */
  unsubmittedBefore(cutoff: Date): Promise<string[]>;
  create(data: CreateReimbursementData): Promise<ReimbursementRequest>;
  findById(id: string): Promise<ReimbursementRequest | null>;
  findByTransferId(transferId: string): Promise<ReimbursementRequest | null>;
  /** An active (non-rejected) request already tied to this maintenance, if any. */
  findActiveByMaintenanceId(
    maintenanceId: string,
  ): Promise<ReimbursementRequest | null>;
  /** A customer's requests, newest first (portal). */
  listByCustomer(customerId: string): Promise<ReimbursementRequest[]>;
  /** A rental's requests, newest first (portal + staff rental view). */
  listByRental(rentalId: string): Promise<ReimbursementRequest[]>;
  /**
   * All requests, newest first, enriched with customerName + rentalCode. When
   * `status` is given, filters to it (staff list / pending queue).
   */
  listAll(status?: ReimbursementStatus): Promise<ReimbursementRequest[]>;
  countPending(): Promise<number>;
  /** Pedidos por id (navegador de documentos nomeia as pastas). */
  byIds(ids: string[]): Promise<ReimbursementRequest[]>;
  update(
    id: string,
    data: UpdateReimbursementData,
  ): Promise<ReimbursementRequest>;
}
