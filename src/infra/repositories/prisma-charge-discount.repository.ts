import type { ChargeDiscount as Row, PrismaClient } from "@prisma/client";
import type {
  ChargeDiscount,
  ChargeDiscountStatus,
  ChargeDiscountStore,
  FineReviewCandidate,
  FineReviewSource,
} from "@/core/payments/charge-discount";
import { toEntity as toPayment } from "./prisma-payment.repository";

const toDiscount = (r: Row): ChargeDiscount => ({
  id: r.id,
  rentalId: r.rentalId,
  customerId: r.customerId,
  sourcePaymentId: r.sourcePaymentId,
  amount: r.amount.toNumber(),
  reason: r.reason,
  status: r.status as ChargeDiscountStatus,
  appliedPaymentId: r.appliedPaymentId,
  rentCreditId: r.rentCreditId,
  createdByUserId: r.createdByUserId,
  createdAt: r.createdAt,
  appliedAt: r.appliedAt,
});

export class PrismaChargeDiscountRepository implements ChargeDiscountStore, FineReviewSource {
  constructor(private readonly db: PrismaClient) {}

  async findBySource(paymentId: string) {
    const r = await this.db.chargeDiscount.findUnique({ where: { sourcePaymentId: paymentId } });
    return r ? toDiscount(r) : null;
  }

  async listBySources(paymentIds: string[]) {
    if (paymentIds.length === 0) return [];
    return (await this.db.chargeDiscount.findMany({ where: { sourcePaymentId: { in: paymentIds } } })).map(toDiscount);
  }

  async listPending(rentalId: string) {
    return (
      await this.db.chargeDiscount.findMany({ where: { rentalId, status: "PENDING" }, orderBy: { createdAt: "asc" } })
    ).map(toDiscount);
  }

  async listPendingAll() {
    return (await this.db.chargeDiscount.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" } })).map(
      toDiscount,
    );
  }

  async create(data: Parameters<ChargeDiscountStore["create"]>[0]) {
    return toDiscount(await this.db.chargeDiscount.create({ data: { ...data, status: "PENDING" } }));
  }

  async markApplied(id: string, data: { appliedPaymentId: string; rentCreditId: string | null }) {
    await this.db.chargeDiscount.update({ where: { id }, data: { ...data, status: "APPLIED", appliedAt: new Date() } });
  }

  /**
   * Our charges (Asaas or manual) with a late fee above the rule — open, or paid
   * with surcharge — of rentals still running (owner, 21/11: an ended rental
   * has no next charge to discount; stand-alone charges stay out too).
   */
  async candidates(ruleFinePercent: number): Promise<FineReviewCandidate[]> {
    const rows = await this.db.payment.findMany({
      where: {
        finePercent: { gt: ruleFinePercent },
        status: { in: ["PENDING", "OVERDUE", "RECEIVED", "CONFIRMED"] },
        rental: { status: { notIn: ["DRAFT", "RETURNED", "CANCELLED", "WITHDRAWN"] } },
      },
      include: { rental: { select: { code: true } } },
      orderBy: { dueDate: "desc" },
      take: 300,
    });
    const customerIds = [...new Set(rows.map((r) => r.customerId).filter((id): id is string => !!id))];
    const customers = new Map(
      (await this.db.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })).map(
        (c) => [c.id, c.name],
      ),
    );
    return rows.map((r) => ({
      payment: toPayment(r),
      customerName: r.customerId ? (customers.get(r.customerId) ?? null) : null,
      rentalCode: r.rental?.code ?? null,
    }));
  }
}
