import { Prisma, type PrismaClient, type PaymentLink as PaymentLinkRow } from "@prisma/client";
import type { GroupedCharge, PaymentLink } from "@/core/payment-links/payment-link.entity";
import type {
  CreatePaymentLinkData,
  PaymentLinkRepository,
} from "@/core/payment-links/payment-link.repository";

const num = (v: Prisma.Decimal | null) => (v == null ? null : v.toNumber());

function toEntity(row: PaymentLinkRow): PaymentLink {
  return {
    id: row.id,
    token: row.token,
    kind: row.kind === "CHARGE" ? "CHARGE" : "BALANCE",
    rentalId: row.rentalId,
    customerId: row.customerId,
    amount: row.amount.toNumber(),
    description: row.description,
    referenceDate: row.referenceDate,
    status: row.status,
    expiresAt: row.expiresAt,
    pixPaymentId: row.pixPaymentId,
    paidMethod: (row.paidMethod as PaymentLink["paidMethod"]) ?? null,
    paidAt: row.paidAt,
    installments: row.installments,
    grossAmount: num(row.grossAmount),
    cardExternalId: row.cardExternalId,
    cardLast4: row.cardLast4,
    cardBrand: row.cardBrand,
    cardPaymentId: row.cardPaymentId,
    groupedCharges: Array.isArray(row.groupedCharges)
      ? (row.groupedCharges as unknown as GroupedCharge[])
      : [],
    failedCardAttempts: row.failedCardAttempts,
    renewCount: row.renewCount,
    createdByUserId: row.createdByUserId,
    canceledAt: row.canceledAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toData(data: Partial<PaymentLink>): Prisma.PaymentLinkUncheckedUpdateInput {
  const { groupedCharges, ...rest } = data;
  return {
    ...rest,
    ...(groupedCharges ? { groupedCharges: groupedCharges as unknown as Prisma.InputJsonValue } : {}),
  } as Prisma.PaymentLinkUncheckedUpdateInput;
}

export class PrismaPaymentLinkRepository implements PaymentLinkRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreatePaymentLinkData): Promise<PaymentLink> {
    const row = await this.db.paymentLink.create({
      data: {
        ...data,
        groupedCharges: data.groupedCharges as unknown as Prisma.InputJsonValue,
      },
    });
    return toEntity(row);
  }

  async findById(id: string) {
    const row = await this.db.paymentLink.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findByToken(token: string) {
    const row = await this.db.paymentLink.findUnique({ where: { token } });
    return row ? toEntity(row) : null;
  }

  async findByPixPaymentId(paymentId: string) {
    const row = await this.db.paymentLink.findFirst({ where: { pixPaymentId: paymentId } });
    return row ? toEntity(row) : null;
  }

  async listByRental(rentalId: string) {
    const rows = await this.db.paymentLink.findMany({
      where: { rentalId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async update(id: string, data: Partial<PaymentLink>) {
    const row = await this.db.paymentLink.update({ where: { id }, data: toData(data) });
    return toEntity(row);
  }

  async addFailedCardAttempt(id: string) {
    const row = await this.db.paymentLink.update({
      where: { id },
      data: { failedCardAttempts: { increment: 1 } },
    });
    return row.failedCardAttempts;
  }

  async claimCardProcessing(id: string, now: Date, staleBefore: Date) {
    const { count } = await this.db.paymentLink.updateMany({
      where: {
        id,
        status: "OPEN",
        OR: [{ cardProcessingAt: null }, { cardProcessingAt: { lt: staleBefore } }],
      },
      data: { cardProcessingAt: now },
    });
    return count === 1;
  }

  async releaseCardProcessing(id: string) {
    await this.db.paymentLink.update({ where: { id }, data: { cardProcessingAt: null } });
  }

  async claimPaid(id: string, data: Partial<PaymentLink>) {
    const { count } = await this.db.paymentLink.updateMany({
      where: { id, status: "OPEN" },
      data: { ...(toData(data) as Prisma.PaymentLinkUncheckedUpdateManyInput), status: "PAID" },
    });
    return count === 1;
  }
}
