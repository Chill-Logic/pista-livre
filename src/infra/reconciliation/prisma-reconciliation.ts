import type { PrismaClient } from "@prisma/client";
import type {
  ReconciliationDataPort,
  ReconciliationDismissalRepository,
} from "@/core/reconciliation/reconciliation.service";
import { dismissKey } from "@/core/reconciliation/reconciliation";
import { paymentPurposeLabel } from "@/lib/labels";
import { REAL_CUSTOMER } from "@/infra/db/metrics-scope";

/** Rentals that can still receive a pix (active or being contracted). */
const LIVE = ["RESERVED", "CONTRACT_PENDING", "SIGNED", "AWAITING_CAUTION", "AWAITING_DELIVERY", "ACTIVE"] as const;
/** Ended recently still receive the last payments (a debt being paid off). */
const ENDED = ["RETURNED"] as const;

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const num = (v: { toNumber(): number } | null | undefined) => (v ? v.toNumber() : 0);

/** Candidates for the matcher, read straight from our tables (names only — no CPF). */
export class PrismaReconciliationData implements ReconciliationDataPort {
  constructor(private readonly prisma: PrismaClient) {}

  async load(since: string) {
    const from = new Date(`${since}T00:00:00Z`);
    const [customers, rentals, open, receipts, settled] = await Promise.all([
      this.prisma.customer.findMany({ where: REAL_CUSTOMER, select: { id: true, name: true } }),
      this.prisma.rental.findMany({
        where: { status: { in: [...LIVE, ...ENDED] } },
        select: { id: true, code: true, customerId: true, ratePeriod: true, status: true, vehicle: { select: { plate: true } } },
      }),
      this.prisma.payment.findMany({
        where: {
          status: { in: ["PENDING", "OVERDUE"] },
          OR: [{ externalId: { not: null } }, { provider: "manual" }],
        },
        select: {
          id: true,
          customerId: true,
          rentalId: true,
          amount: true,
          dueDate: true,
          purpose: true,
          label: true,
          provider: true,
          rental: { select: { code: true, customerId: true } },
        },
      }),
      this.prisma.rentReceipt.findMany({
        where: { receivedAt: { gte: from } },
        select: { amount: true, receivedAt: true, rental: { select: { customerId: true } } },
      }),
      this.prisma.payment.findMany({
        where: { paidAt: { gte: from }, paidValue: { not: null } },
        select: { paidValue: true, paidAt: true, customerId: true, rental: { select: { customerId: true } } },
      }),
    ]);

    return {
      customers,
      rentals: rentals.map((r) => ({
        id: r.id,
        code: r.code,
        customerId: r.customerId,
        ratePeriod: r.ratePeriod,
        live: (LIVE as readonly string[]).includes(r.status),
        plate: r.vehicle?.plate ?? null,
      })),
      openCharges: open.flatMap((p) => {
        const customerId = p.customerId ?? p.rental?.customerId;
        if (!customerId) return [];
        return [
          {
            id: p.id,
            customerId,
            rentalId: p.rentalId,
            rentalCode: p.rental?.code ?? null,
            amount: num(p.amount),
            dueDate: day(p.dueDate),
            label: p.label || paymentPurposeLabel(p.purpose),
            channel: p.provider === "manual" ? ("manual" as const) : ("asaas" as const),
          },
        ];
      }),
      recorded: [
        ...receipts.map((r) => ({ customerId: r.rental.customerId, date: day(r.receivedAt) as string, amount: num(r.amount) })),
        ...settled.flatMap((p) => {
          const customerId = p.customerId ?? p.rental?.customerId;
          return customerId && p.paidAt
            ? [{ customerId, date: day(p.paidAt) as string, amount: num(p.paidValue) }]
            : [];
        }),
      ],
    };
  }
}

export class PrismaReconciliationDismissals implements ReconciliationDismissalRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async keysFor(bankKeys: string[]): Promise<Set<string>> {
    if (bankKeys.length === 0) return new Set();
    const rows = await this.prisma.reconciliationDismissal.findMany({
      where: { bankKey: { in: bankKeys } },
      select: { bankKey: true, targetKey: true },
    });
    return new Set(rows.map((r) => dismissKey(r.bankKey, r.targetKey)));
  }

  async dismiss(input: { bankKey: string; targetKey: string; userId: string | null }): Promise<void> {
    await this.prisma.reconciliationDismissal.upsert({
      where: { bankKey_targetKey: { bankKey: input.bankKey, targetKey: input.targetKey } },
      create: { bankKey: input.bankKey, targetKey: input.targetKey, createdByUserId: input.userId },
      update: {},
    });
  }
}
