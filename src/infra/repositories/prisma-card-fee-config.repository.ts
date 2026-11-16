import { Prisma, type PrismaClient } from "@prisma/client";
import type { CardFeeConfigRepository } from "@/core/payment-links/card-fee-config";
import type { CardAnticipation, CardFeeBand } from "@/core/payment-links/payment-link.entity";

/** A tabela de juros do cartão mora na empresa (uma só hoje; multi-tenant depois). */
export class PrismaCardFeeConfigRepository implements CardFeeConfigRepository {
  constructor(private readonly db: PrismaClient) {}

  async get(): Promise<unknown | null> {
    const company = await this.db.company.findFirst({ select: { cardFeeBands: true } });
    return company?.cardFeeBands ?? null;
  }

  async getAnticipation(): Promise<unknown | null> {
    const company = await this.db.company.findFirst({ select: { cardAnticipation: true } });
    return company?.cardAnticipation ?? null;
  }

  async saveAnticipation(value: CardAnticipation | null): Promise<void> {
    const company = await this.db.company.findFirst({ select: { id: true } });
    if (!company) return;
    await this.db.company.update({
      where: { id: company.id },
      data: { cardAnticipation: value ? (value as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
    });
  }

  async save(bands: CardFeeBand[] | null): Promise<void> {
    const company = await this.db.company.findFirst({ select: { id: true } });
    if (!company) return;
    await this.db.company.update({
      where: { id: company.id },
      data: { cardFeeBands: bands ? (bands as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
    });
  }
}
