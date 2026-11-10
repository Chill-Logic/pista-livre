import type { Prisma, PrismaClient } from "@prisma/client";
import type { PaymentCardValues } from "@/core/payment-cards/payment-card.dto";
import type { PaymentCard, PaymentCardHolder } from "@/core/payment-cards/payment-card.entity";
import type { PaymentCardRepository } from "@/core/payment-cards/payment-card.repository";

const include = { holderUser: { select: { name: true } } } as const;
type CardRow = Prisma.PaymentCardGetPayload<{ include: typeof include }>;

function toCard(r: CardRow): PaymentCard {
  return {
    id: r.id,
    name: r.name,
    lastDigits: r.lastDigits,
    holderType: r.holderType as PaymentCardHolder,
    holderUserId: r.holderUserId,
    holderName: r.holderUser?.name ?? null,
    foreignSurchargePercent: r.foreignSurchargePercent.toNumber(),
    active: r.active,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export class PrismaPaymentCardRepository implements PaymentCardRepository {
  constructor(private readonly db: PrismaClient) {}

  async list(): Promise<PaymentCard[]> {
    const rows = await this.db.paymentCard.findMany({ include, orderBy: { name: "asc" } });
    return rows.map(toCard);
  }

  async findById(id: string): Promise<PaymentCard | null> {
    const row = await this.db.paymentCard.findUnique({ where: { id }, include });
    return row ? toCard(row) : null;
  }

  async create(data: PaymentCardValues): Promise<PaymentCard> {
    return toCard(await this.db.paymentCard.create({ data, include }));
  }

  async update(id: string, data: PaymentCardValues): Promise<PaymentCard> {
    return toCard(await this.db.paymentCard.update({ where: { id }, data, include }));
  }

  async delete(id: string): Promise<void> {
    await this.db.paymentCard.delete({ where: { id } });
  }

  async usageCount(id: string): Promise<number> {
    const [suppliers, expenses] = await Promise.all([
      this.db.supplier.count({ where: { paymentCardId: id } }),
      this.db.expense.count({ where: { paymentCardId: id } }),
    ]);
    return suppliers + expenses;
  }
}
