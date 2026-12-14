import type { Prisma, PrismaClient } from "@prisma/client";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import type {
  PixKeyType,
  ReimbursementRequest,
  ReimbursementStatus,
} from "@/core/reimbursements/reimbursement.entity";
import type {
  CreateReimbursementData,
  ReimbursementRepository,
  UpdateReimbursementData,
} from "@/core/reimbursements/reimbursement.repository";

// Include customer name + rental code so the staff list needs no extra queries.
const withRefs = {
  customer: { select: { name: true } },
  rental: { select: { code: true } },
} satisfies Prisma.ReimbursementRequestInclude;

type Row = Prisma.ReimbursementRequestGetPayload<{ include: typeof withRefs }>;

function toEntity(row: Row): ReimbursementRequest {
  return {
    id: row.id,
    customerId: row.customerId,
    rentalId: row.rentalId,
    maintenanceId: row.maintenanceId,
    walletMethodId: row.walletMethodId,
    pixOwnerName: row.pixOwnerName,
    mileage: row.mileage,
    amount: row.amount.toNumber(),
    reason: row.reason,
    pixKey: fieldCipher.decrypt(row.pixKey),
    pixKeyType: row.pixKeyType as PixKeyType,
    status: row.status as ReimbursementStatus,
    staffNote: row.staffNote,
    reviewedByUserId: row.reviewedByUserId,
    reviewedAt: row.reviewedAt,
    transferId: row.transferId,
    approvedAt: row.approvedAt,
    approvedByUserId: row.approvedByUserId,
    notMaintenanceReason: row.notMaintenanceReason,
    paidAt: row.paidAt,
    paidAmount: row.paidAmount?.toNumber() ?? null,
    paidNote: row.paidNote,
    notifiedAt: row.notifiedAt ?? null,
    createdAt: row.createdAt,
    customerName: row.customer?.name,
    rentalCode: row.rental?.code ?? null,
  };
}

export class PrismaReimbursementRepository implements ReimbursementRepository {
  constructor(private readonly db: PrismaClient) {}

  async delete(id: string): Promise<void> {
    await this.db.reimbursementRequest.delete({ where: { id } });
  }

  async claimSubmitted(id: string): Promise<boolean> {
    const { count } = await this.db.reimbursementRequest.updateMany({
      where: { id, submittedAt: null },
      data: { submittedAt: new Date() },
    });
    return count === 1;
  }

  async unsubmittedBefore(cutoff: Date): Promise<string[]> {
    const rows = await this.db.reimbursementRequest.findMany({
      where: { submittedAt: null, createdAt: { lt: cutoff } },
      select: { id: true },
      take: 50,
    });
    return rows.map((r) => r.id);
  }

  async create(data: CreateReimbursementData): Promise<ReimbursementRequest> {
    const row = await this.db.reimbursementRequest.create({
      data: {
        customerId: data.customerId,
        rentalId: data.rentalId,
        maintenanceId: data.maintenanceId,
        walletMethodId: data.walletMethodId,
        pixOwnerName: data.pixOwnerName,
        mileage: data.mileage ?? null,
        amount: data.amount,
        reason: data.reason,
        pixKey: fieldCipher.encrypt(data.pixKey),
        pixKeyType: data.pixKeyType,
      },
      include: withRefs,
    });
    return toEntity(row);
  }

  async findById(id: string): Promise<ReimbursementRequest | null> {
    const row = await this.db.reimbursementRequest.findUnique({
      where: { id },
      include: withRefs,
    });
    return row ? toEntity(row) : null;
  }

  async findByTransferId(
    transferId: string,
  ): Promise<ReimbursementRequest | null> {
    const row = await this.db.reimbursementRequest.findUnique({
      where: { transferId },
      include: withRefs,
    });
    return row ? toEntity(row) : null;
  }

  async findActiveByMaintenanceId(
    maintenanceId: string,
  ): Promise<ReimbursementRequest | null> {
    const row = await this.db.reimbursementRequest.findFirst({
      where: { maintenanceId, status: { not: "REJECTED" } },
      orderBy: { createdAt: "desc" },
      include: withRefs,
    });
    return row ? toEntity(row) : null;
  }

  async listByCustomer(customerId: string): Promise<ReimbursementRequest[]> {
    const rows = await this.db.reimbursementRequest.findMany({
      where: { customerId },
      orderBy: { createdAt: "desc" },
      include: withRefs,
    });
    return rows.map(toEntity);
  }

  async listByRental(rentalId: string): Promise<ReimbursementRequest[]> {
    const rows = await this.db.reimbursementRequest.findMany({
      where: { rentalId },
      orderBy: { createdAt: "desc" },
      include: withRefs,
    });
    return rows.map(toEntity);
  }

  async listAll(status?: ReimbursementStatus): Promise<ReimbursementRequest[]> {
    const rows = await this.db.reimbursementRequest.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "desc" },
      include: withRefs,
    });
    return rows.map(toEntity);
  }

  async byIds(ids: string[]): Promise<ReimbursementRequest[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.reimbursementRequest.findMany({
      where: { id: { in: ids } },
      include: withRefs,
    });
    return rows.map(toEntity);
  }

  countPending(): Promise<number> {
    return this.db.reimbursementRequest.count({ where: { status: "PENDING" } });
  }

  async update(
    id: string,
    data: UpdateReimbursementData,
  ): Promise<ReimbursementRequest> {
    const row = await this.db.reimbursementRequest.update({
      where: { id },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.staffNote !== undefined ? { staffNote: data.staffNote } : {}),
        ...(data.reviewedByUserId !== undefined
          ? { reviewedByUserId: data.reviewedByUserId }
          : {}),
        ...(data.reviewedAt !== undefined
          ? { reviewedAt: data.reviewedAt }
          : {}),
        ...(data.transferId !== undefined
          ? { transferId: data.transferId }
          : {}),
        ...(data.approvedAt !== undefined ? { approvedAt: data.approvedAt } : {}),
        ...(data.approvedByUserId !== undefined ? { approvedByUserId: data.approvedByUserId } : {}),
        ...(data.maintenanceId !== undefined ? { maintenanceId: data.maintenanceId } : {}),
        ...(data.notMaintenanceReason !== undefined ? { notMaintenanceReason: data.notMaintenanceReason } : {}),
        ...(data.pixKey !== undefined
          ? { pixKey: fieldCipher.encrypt(data.pixKey) }
          : {}),
        ...(data.pixKeyType !== undefined
          ? { pixKeyType: data.pixKeyType }
          : {}),
        ...(data.paidAt !== undefined ? { paidAt: data.paidAt } : {}),
        ...(data.paidAmount !== undefined ? { paidAmount: data.paidAmount } : {}),
        ...(data.paidNote !== undefined ? { paidNote: data.paidNote } : {}),
      },
      include: withRefs,
    });
    return toEntity(row);
  }
}
