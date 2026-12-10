import { Prisma, type PrismaClient } from "@prisma/client";
import {
  alreadyReconciled,
  type BankLinkPort,
  type ReconciliationDataPort,
  type ReconciliationDismissalRepository,
} from "@/core/reconciliation/reconciliation.service";
import { dismissKey, paymentDay } from "@/core/reconciliation/reconciliation";
import { ConflictError } from "@/core/shared/errors";
import { paymentPurposeLabel } from "@/lib/labels";

/** Rentals that can still receive a pix (active or being contracted). */
const LIVE = ["RESERVED", "CONTRACT_PENDING", "SIGNED", "AWAITING_CAUTION", "AWAITING_DELIVERY", "ACTIVE"] as const;
/** Ended recently still receive the last payments (a debt being paid off). */
const ENDED = ["RETURNED"] as const;

/** Due dates are calendar dates (midnight UTC): their UTC day is the day. */
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
/** A claim on a charge that is still unpaid after this long is a settlement that was undone. */
const STALE_CLAIM_MS = 10 * 60_000;
/** Settled charges count as paid only in these statuses. */
const PAID = ["RECEIVED", "CONFIRMED"] as const;
const num = (v: { toNumber(): number } | null | undefined) => (v ? v.toNumber() : 0);

/** Candidates for the matcher, read straight from our tables (names only — no CPF). */
export class PrismaReconciliationData implements ReconciliationDataPort {
  constructor(private readonly prisma: PrismaClient) {}

  async load(since: string) {
    const from = new Date(`${since}T00:00:00Z`);
    const [customers, rentals, open, receipts, settled] = await Promise.all([
      this.prisma.customer.findMany({ where: { isTest: false }, select: { id: true, name: true } }),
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
      // Only records WITHOUT a bank line feed the legacy "already done" guess:
      // the linked ones are matched by their key (BankLinkPort.linkedKeys).
      this.prisma.rentReceipt.findMany({
        where: { receivedAt: { gte: from }, bankKey: null },
        select: { amount: true, receivedAt: true, rental: { select: { customerId: true } } },
      }),
      this.prisma.payment.findMany({
        where: { paidAt: { gte: from }, paidValue: { not: null }, bankKey: null },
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
        // The day as the operation sees it (Brasília), not the UTC slice of an instant.
        ...receipts.map((r) => ({ customerId: r.rental.customerId, date: paymentDay(r.receivedAt), amount: num(r.amount) })),
        ...settled.flatMap((p) => {
          const customerId = p.customerId ?? p.rental?.customerId;
          return customerId && p.paidAt
            ? [{ customerId, date: paymentDay(p.paidAt), amount: num(p.paidValue) }]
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

/**
 * The bank line ↔ record link. Unique per table (`rent_receipts.bankKey`,
 * `payments.bankKey`); across the two tables the service checks before
 * writing (`linkedKeys`), which leaves only a sub-second race between two
 * different kinds — the same kind twice is barred by the index.
 */
export class PrismaBankLinks implements BankLinkPort {
  constructor(private readonly prisma: PrismaClient) {}

  async linkedKeys(bankKeys: string[]): Promise<Set<string>> {
    if (bankKeys.length === 0) return new Set();
    const [receipts, payments] = await Promise.all([
      this.prisma.rentReceipt.findMany({ where: { bankKey: { in: bankKeys } }, select: { bankKey: true } }),
      // A charge whose settlement was undone does not hold the line any more.
      this.prisma.payment.findMany({
        where: { bankKey: { in: bankKeys }, status: { in: [...PAID] } },
        select: { bankKey: true },
      }),
    ]);
    return new Set([...receipts, ...payments].map((r) => r.bankKey as string));
  }

  async claimPayment(paymentId: string, bankKey: string): Promise<void> {
    // A charge that held this line but is no longer paid (settlement undone at
    // the gateway) lets go — only when untouched for a while: a claim seconds
    // old is a settlement still in flight, and taking it would use the pix twice.
    await this.prisma.payment.updateMany({
      where: {
        bankKey,
        id: { not: paymentId },
        status: { notIn: [...PAID] },
        updatedAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) },
      },
      data: { bankKey: null },
    });
    try {
      const { count } = await this.prisma.payment.updateMany({
        where: { id: paymentId, OR: [{ bankKey: null }, { bankKey }] },
        data: { bankKey },
      });
      if (count === 0) {
        throw new ConflictError("Esta cobrança já foi baixada com outro pix do extrato.");
      }
    } catch (error) {
      if (isUniqueViolation(error)) throw alreadyReconciled();
      throw error;
    }
  }

  async releasePayment(paymentId: string, bankKey: string): Promise<void> {
    await this.prisma.payment.updateMany({ where: { id: paymentId, bankKey }, data: { bankKey: null } });
  }
}

/** P2002 by code (instanceof breaks across bundles — see CLAUDE.md). */
export function isUniqueViolation(error: unknown): boolean {
  return (
    (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") ||
    (error as { code?: string } | null)?.code === "P2002"
  );
}
