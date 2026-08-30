import type { Payment as PaymentRow, PrismaClient } from "@prisma/client";
import type {
  Payment,
  PaymentPurpose,
  PaymentStatus,
} from "@/core/payments/payment.entity";
import type { PaymentMethod } from "@/core/ports/payment-gateway.port";
import type {
  CreatePaymentData,
  PaymentRepository,
  PaymentSummary,
} from "@/core/payments/payment.repository";

function toEntity(row: PaymentRow): Payment {
  return {
    id: row.id,
    rentalId: row.rentalId,
    provider: row.provider,
    externalId: row.externalId,
    externalReference: row.externalReference,
    purpose: row.purpose as PaymentPurpose,
    label: row.label,
    method: row.method as PaymentMethod,
    status: row.status as PaymentStatus,
    amount: row.amount.toNumber(),
    dueDate: row.dueDate,
    invoiceUrl: row.invoiceUrl,
    createdAt: row.createdAt,
  };
}

export class PrismaPaymentRepository implements PaymentRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreatePaymentData): Promise<Payment> {
    const row = await this.db.payment.create({ data });
    return toEntity(row);
  }

  async listByRental(rentalId: string): Promise<Payment[]> {
    const rows = await this.db.payment.findMany({
      where: { rentalId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async findById(id: string): Promise<Payment | null> {
    const row = await this.db.payment.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async existsForRentalOnDate(
    rentalId: string,
    purpose: PaymentPurpose,
    dueDate: Date,
  ): Promise<boolean> {
    const start = new Date(
      Date.UTC(
        dueDate.getUTCFullYear(),
        dueDate.getUTCMonth(),
        dueDate.getUTCDate(),
      ),
    );
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 1);
    const count = await this.db.payment.count({
      where: { rentalId, purpose, dueDate: { gte: start, lt: end } },
    });
    return count > 0;
  }

  async latestRentDueDate(rentalId: string): Promise<Date | null> {
    const row = await this.db.payment.findFirst({
      where: { rentalId, purpose: "RENT", dueDate: { not: null } },
      orderBy: { dueDate: "desc" },
      select: { dueDate: true },
    });
    return row?.dueDate ?? null;
  }

  async deleteById(id: string): Promise<void> {
    await this.db.payment.delete({ where: { id } });
  }

  async findByExternalId(
    provider: string,
    externalId: string,
  ): Promise<PaymentSummary | null> {
    const row = await this.db.payment.findFirst({
      where: { provider, externalId },
      select: { id: true, rentalId: true, status: true },
    });
    return row ? { ...row, status: row.status as PaymentStatus } : null;
  }

  async updateStatus(
    id: string,
    status: PaymentStatus,
  ): Promise<PaymentSummary> {
    const row = await this.db.payment.update({
      where: { id },
      data: { status },
      select: { id: true, rentalId: true, status: true },
    });
    return { ...row, status: row.status as PaymentStatus };
  }

  async updateDetails(
    id: string,
    data: {
      amount?: number;
      dueDate?: Date | null;
      status?: PaymentStatus;
      invoiceUrl?: string | null;
    },
  ): Promise<PaymentSummary> {
    const row = await this.db.payment.update({
      where: { id },
      data: {
        ...(data.amount !== undefined ? { amount: data.amount } : {}),
        ...(data.dueDate !== undefined ? { dueDate: data.dueDate } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.invoiceUrl !== undefined ? { invoiceUrl: data.invoiceUrl } : {}),
      },
      select: { id: true, rentalId: true, status: true },
    });
    return { ...row, status: row.status as PaymentStatus };
  }
}
