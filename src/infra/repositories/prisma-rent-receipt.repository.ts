import type { PrismaClient, RentReceipt as RentReceiptRow } from "@prisma/client";
import { alreadyReconciled } from "@/core/reconciliation/reconciliation.service";
import type { RentReceipt } from "@/core/rentals/rent-receipt.entity";
import { isUniqueViolation } from "@/infra/reconciliation/prisma-reconciliation";
import type {
  CreateRentReceiptData,
  RentReceiptRepository,
} from "@/core/rentals/rent-receipt.repository";

function toEntity(row: RentReceiptRow): RentReceipt {
  return {
    id: row.id,
    rentalId: row.rentalId,
    amount: row.amount.toNumber(),
    receivedAt: row.receivedAt,
    notes: row.notes,
    createdByUserId: row.createdByUserId,
    bankKey: row.bankKey,
    createdAt: row.createdAt,
  };
}

export class PrismaRentReceiptRepository implements RentReceiptRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateRentReceiptData): Promise<RentReceipt> {
    try {
      return toEntity(await this.db.rentReceipt.create({ data }));
    } catch (error) {
      // The only unique column is bankKey: that bank line is already a receipt.
      if (data.bankKey && isUniqueViolation(error)) throw alreadyReconciled();
      throw error;
    }
  }

  async listByRental(rentalId: string): Promise<RentReceipt[]> {
    const rows = await this.db.rentReceipt.findMany({
      where: { rentalId },
      orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toEntity);
  }

  async findById(id: string): Promise<RentReceipt | null> {
    const row = await this.db.rentReceipt.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async delete(id: string): Promise<void> {
    await this.db.rentReceipt.delete({ where: { id } });
  }
}
