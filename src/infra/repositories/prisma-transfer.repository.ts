import type { PrismaClient, Transfer as Row } from "@prisma/client";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import type {
  Transfer,
  TransferPurpose,
  TransferSourceAccount,
  TransferStatus,
} from "@/core/transfers/transfer.entity";
import type {
  CreateTransferData,
  TransferDestination,
  TransferRepository,
  UpdateTransferData,
} from "@/core/transfers/transfer.repository";

function toEntity(row: Row, customerName?: string | null): Transfer {
  return {
    id: row.id,
    companyId: row.companyId,
    sourceAccount: row.sourceAccount as TransferSourceAccount,
    purpose: row.purpose as TransferPurpose,
    amount: row.amount.toNumber(),
    pixKey: fieldCipher.decrypt(row.pixKey),
    pixKeyType: row.pixKeyType as PixKeyType,
    pixOwnerName: row.pixOwnerName,
    description: row.description,
    customerId: row.customerId,
    reimbursementRequestId: row.reimbursementRequestId,
    externalTransferId: row.externalTransferId,
    endToEnd: row.endToEnd,
    status: row.status as TransferStatus,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    customerName: customerName ?? undefined,
  };
}

export class PrismaTransferRepository implements TransferRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateTransferData): Promise<Transfer> {
    const row = await this.db.transfer.create({
      data: {
        sourceAccount: data.sourceAccount,
        purpose: data.purpose,
        amount: data.amount,
        pixKey: fieldCipher.encrypt(data.pixKey),
        pixKeyType: data.pixKeyType,
        pixOwnerName: data.pixOwnerName,
        description: data.description,
        customerId: data.customerId,
        reimbursementRequestId: data.reimbursementRequestId ?? null,
        status: data.status,
        createdByUserId: data.createdByUserId,
      },
    });
    return toEntity(row);
  }

  async findById(id: string): Promise<Transfer | null> {
    const row = await this.db.transfer.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findByExternalId(externalTransferId: string): Promise<Transfer | null> {
    const row = await this.db.transfer.findUnique({
      where: { externalTransferId },
    });
    return row ? toEntity(row) : null;
  }

  async listAll(): Promise<Transfer[]> {
    const rows = await this.db.transfer.findMany({
      orderBy: { createdAt: "desc" },
    });
    const names = await this.customerNames(
      rows.map((r) => r.customerId).filter((v): v is string => Boolean(v)),
    );
    return rows.map((r) => toEntity(r, r.customerId ? names.get(r.customerId) : null));
  }

  async update(id: string, data: UpdateTransferData): Promise<Transfer> {
    const row = await this.db.transfer.update({
      where: { id },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.externalTransferId !== undefined
          ? { externalTransferId: data.externalTransferId }
          : {}),
        ...(data.endToEnd !== undefined ? { endToEnd: data.endToEnd } : {}),
      },
    });
    return toEntity(row);
  }

  async recentDestinations(limit = 10): Promise<TransferDestination[]> {
    // pixKey is encrypted with a random IV, so we can't GROUP BY in SQL — pull a
    // recent window, decrypt, and dedupe by the plaintext key in memory.
    const rows = await this.db.transfer.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const seen = new Set<string>();
    const out: TransferDestination[] = [];
    for (const r of rows) {
      const pixKey = fieldCipher.decrypt(r.pixKey);
      if (seen.has(pixKey)) continue;
      seen.add(pixKey);
      out.push({
        pixKey,
        pixKeyType: r.pixKeyType as PixKeyType,
        ownerName: r.pixOwnerName,
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  private async customerNames(
    ids: string[],
  ): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const customers = await this.db.customer.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, name: true },
    });
    return new Map(customers.map((c) => [c.id, c.name]));
  }
}
