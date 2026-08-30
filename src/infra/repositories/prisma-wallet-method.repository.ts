import type { WalletMethod as Row, PrismaClient } from "@prisma/client";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import type { WalletMethod, WalletMethodType } from "@/core/wallet/wallet-method.entity";
import type {
  CreatePixMethodData,
  WalletMethodRepository,
} from "@/core/wallet/wallet-method.repository";

function toEntity(row: Row): WalletMethod {
  return {
    id: row.id,
    customerId: row.customerId,
    type: row.type as WalletMethodType,
    label: row.label,
    isDefault: row.isDefault,
    active: row.active,
    pixKey: fieldCipher.decrypt(row.pixKey),
    pixKeyType: row.pixKeyType as PixKeyType | null,
    ownerName: row.ownerName,
    ownerDocument: row.ownerDocument,
    bank: row.bank,
    validatedAt: row.validatedAt,
    cardToken: row.cardToken,
    cardBrand: row.cardBrand,
    cardLast4: row.cardLast4,
    cardHolder: row.cardHolder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaWalletMethodRepository implements WalletMethodRepository {
  constructor(private readonly db: PrismaClient) {}

  async createPix(data: CreatePixMethodData): Promise<WalletMethod> {
    const row = await this.db.walletMethod.create({
      data: {
        customerId: data.customerId,
        type: "PIX",
        label: data.label,
        isDefault: data.isDefault,
        pixKey: fieldCipher.encrypt(data.pixKey),
        pixKeyType: data.pixKeyType,
        ownerName: data.ownerName,
        ownerDocument: data.ownerDocument,
        bank: data.bank,
        validatedAt: data.validatedAt,
      },
    });
    return toEntity(row);
  }

  async findById(id: string): Promise<WalletMethod | null> {
    const row = await this.db.walletMethod.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async listByCustomer(customerId: string): Promise<WalletMethod[]> {
    const rows = await this.db.walletMethod.findMany({
      where: { customerId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    return rows.map(toEntity);
  }

  countByCustomer(customerId: string): Promise<number> {
    return this.db.walletMethod.count({ where: { customerId } });
  }

  async clearDefault(customerId: string): Promise<void> {
    await this.db.walletMethod.updateMany({
      where: { customerId, isDefault: true },
      data: { isDefault: false },
    });
  }

  async setDefault(id: string): Promise<void> {
    await this.db.walletMethod.update({
      where: { id },
      data: { isDefault: true },
    });
  }

  async delete(id: string): Promise<void> {
    await this.db.walletMethod.delete({ where: { id } });
  }
}
