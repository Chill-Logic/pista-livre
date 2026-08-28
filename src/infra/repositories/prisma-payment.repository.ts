import type { PrismaClient } from "@prisma/client";
import type { PaymentStatus } from "@/core/payments/payment.entity";
import type {
  PaymentRepository,
  PaymentSummary,
} from "@/core/payments/payment.repository";

export class PrismaPaymentRepository implements PaymentRepository {
  constructor(private readonly db: PrismaClient) {}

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
}
