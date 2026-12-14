/**
 * The partner account on the database: loads closings and payments and hands
 * them to the pure account (`core/partners/partner-account.ts`); records a
 * payout paid OUTSIDE the system (closing the ended months up to its
 * reference) and deletes one (reopening the months it closed). Used by the
 * API routes and the AI tools — no `next/*`.
 */
import { prisma } from "@/infra/db/prisma";
import { container } from "@/infra/container";
import { NotFoundError, ValidationError, ConflictError } from "@/core/shared/errors";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import type { PartnerContract } from "@/core/partners/partner.entity";
import {
  assertPaymentDeletable,
  partnerAccount,
  planPayment,
  reviveStatement,
  serializeStatement,
  type PartnerAccount,
  type PayoutClosingRecord,
  type PayoutPaymentRecord,
} from "@/core/partners/partner-account";
import { loadPayoutFacts } from "./partner-payout-source";

const num = (d: { toNumber(): number } | null | undefined) => d?.toNumber() ?? 0;

async function loadClosings(contractId: string): Promise<PayoutClosingRecord[]> {
  const rows = await prisma.partnerPayoutClosing.findMany({ where: { contractId } });
  return rows.map((r) => ({
    year: r.year,
    month: r.month,
    statement: reviveStatement(r.snapshot),
    base: num(r.base),
    adjustments: (r.adjustments as { year: number; month: number; amount: number }[] | null) ?? [],
    carryIn: num(r.carryIn),
    payout: num(r.payout),
    carryOut: num(r.carryOut),
    paymentId: r.paymentId,
    closedAt: r.closedAt,
  }));
}

async function loadPayments(contractId: string): Promise<PayoutPaymentRecord[]> {
  const rows = await prisma.partnerPayoutPayment.findMany({ where: { contractId }, orderBy: { paidAt: "asc" } });
  return rows.map((r) => ({
    id: r.id,
    paidAt: r.paidAt,
    amount: num(r.amount),
    referenceYear: r.referenceYear,
    referenceMonth: r.referenceMonth,
    notes: r.notes,
    notifiedAt: r.notifiedAt,
    createdAt: r.createdAt,
  }));
}

export async function loadPartnerAccount(contract: PartnerContract): Promise<PartnerAccount> {
  const [facts, closings, payments] = await Promise.all([
    loadPayoutFacts(contract),
    loadClosings(contract.id),
    loadPayments(contract.id),
  ]);
  return partnerAccount({
    ...facts,
    closings,
    payments,
    payoutDay: contract.payoutDay,
    payoutFrequency: contract.payoutFrequency,
  });
}

export interface RegisterPayoutInput {
  year: number;
  month: number;
  amount: number;
  /** YYYY-MM-DD. */
  paidAt: string;
  notes: string | null;
}

/** Records a payout paid outside the system; closes the ended months up to the reference. */
export async function registerPartnerPayout(
  contract: PartnerContract,
  input: RegisterPayoutInput,
  userId: string | null,
): Promise<{ id: string; closedMonths: { year: number; month: number }[] }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paidAt)) throw new ValidationError("Data do pagamento inválida");
  const paidAt = new Date(`${input.paidAt}T00:00:00Z`);
  const today = todayCalendarInBrasilia();
  const account = await loadPartnerAccount(contract);
  let plan;
  try {
    plan = planPayment(account, { year: input.year, month: input.month, amount: input.amount, paidAt, today });
  } catch (error) {
    throw new ValidationError(error instanceof Error ? error.message : "Pagamento inválido");
  }
  const amount = Math.round(input.amount * 100) / 100;
  const id = await prisma.$transaction(async (tx) => {
    const payment = await tx.partnerPayoutPayment.create({
      data: {
        contractId: contract.id,
        paidAt,
        amount,
        referenceYear: input.year,
        referenceMonth: input.month,
        notes: input.notes?.trim() || null,
        createdByUserId: userId,
      },
    });
    for (const c of plan) {
      await tx.partnerPayoutClosing.create({
        data: {
          contractId: contract.id,
          year: c.year,
          month: c.month,
          snapshot: serializeStatement(c.statement) as object,
          base: c.base,
          adjustments: c.adjustments,
          carryIn: c.carryIn,
          payout: c.payout,
          carryOut: c.carryOut,
          paymentId: payment.id,
        },
      });
    }
    return payment.id;
  });
  return { id, closedMonths: plan.map((c) => ({ year: c.year, month: c.month })) };
}

/** Deletes a recorded payout (and its receipts); the months it closed reopen. */
export async function deletePartnerPayout(contractId: string, paymentId: string): Promise<void> {
  const payment = await prisma.partnerPayoutPayment.findFirst({ where: { id: paymentId, contractId } });
  if (!payment) throw new NotFoundError("PartnerPayoutPayment", paymentId);
  try {
    assertPaymentDeletable(await loadClosings(contractId), paymentId);
  } catch (error) {
    throw new ConflictError(error instanceof Error ? error.message : "Não dá para excluir este pagamento");
  }
  await container.documents.deleteByOwner("PARTNER_PAYOUT_PAYMENT", paymentId);
  await prisma.$transaction([
    prisma.partnerPayoutClosing.deleteMany({ where: { contractId, paymentId } }),
    prisma.partnerPayoutPayment.delete({ where: { id: paymentId } }),
  ]);
}

/** Receipts of the payments (PARTNER_PAYOUT_PAYMENT documents), by payment id. */
export async function payoutReceipts(paymentIds: string[]) {
  if (!paymentIds.length) return new Map<string, Awaited<ReturnType<typeof container.documents.listByOwnerIds>>>();
  const docs = await container.documents.listByOwnerIds("PARTNER_PAYOUT_PAYMENT", paymentIds);
  const by = new Map<string, typeof docs>();
  for (const d of docs) by.set(d.ownerId, [...(by.get(d.ownerId) ?? []), d]);
  return by;
}
