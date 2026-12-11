/**
 * Caixinha do parceiro no banco: as separações (só registro — o dinheiro vai
 * por fora) cruzadas com a conta do parceiro (`loadPartnerAccount`). Só a
 * gestão usa; a área do parceiro nunca vê. Usado pelas rotas — sem `next/*`.
 */
import { prisma } from "@/infra/db/prisma";
import { NotFoundError, ValidationError } from "@/core/shared/errors";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import type { PartnerContract } from "@/core/partners/partner.entity";
import { partnerSavings, type PartnerSavings, type SavingsEntryRecord } from "@/core/partners/partner-savings";
import { loadPartnerAccount } from "./partner-account-source";

const day = (d: Date) => d.toISOString().slice(0, 10);

async function loadEntries(contractId: string): Promise<SavingsEntryRecord[]> {
  const rows = await prisma.partnerSavingsEntry.findMany({ where: { contractId }, orderBy: { savedAt: "asc" } });
  return rows.map((r) => ({ id: r.id, savedAt: r.savedAt, amount: r.amount.toNumber(), notes: r.notes, createdAt: r.createdAt }));
}

/**
 * The box today. "Recebido" = the payouts of the ended months + what the
 * running month already earned (paid days only, never the forecast).
 */
export async function loadPartnerSavings(contract: PartnerContract): Promise<PartnerSavings> {
  const [account, entries] = await Promise.all([loadPartnerAccount(contract), loadEntries(contract.id)]);
  const running = account.months.filter((m) => m.status === "RUNNING").reduce((s, m) => s + m.statement.totals.payout, 0);
  return partnerSavings({
    received: account.totals.payout + running,
    paid: account.totals.paid,
    entries,
    payouts: account.payments.map((p) => ({ id: p.id, paidAt: p.paidAt, amount: p.amount, createdAt: p.createdAt })),
  });
}

/** As the API returns it (dates as YYYY-MM-DD). */
export function toSavingsDto(s: PartnerSavings) {
  return {
    received: s.received,
    paid: s.paid,
    owed: s.owed,
    saved: s.saved,
    toSave: s.toSave,
    overSaved: s.overSaved,
    totalSeparated: s.totalSeparated,
    movements: s.movements.map((m) => ({ ...m, date: day(m.date) })),
  };
}

export async function createSavingsEntry(
  contract: PartnerContract,
  input: { amount: number; savedAt: string; notes: string | null },
  userId: string,
) {
  if (input.savedAt > day(todayCalendarInBrasilia())) {
    throw new ValidationError("A data não pode ser no futuro", { savedAt: "A data não pode ser no futuro" });
  }
  return prisma.partnerSavingsEntry.create({
    data: {
      contractId: contract.id,
      amount: Math.round(input.amount * 100) / 100,
      savedAt: new Date(`${input.savedAt}T00:00:00Z`),
      notes: input.notes?.trim() || null,
      createdByUserId: userId,
    },
  });
}

export async function deleteSavingsEntry(contractId: string, entryId: string): Promise<void> {
  const found = await prisma.partnerSavingsEntry.findFirst({ where: { id: entryId, contractId }, select: { id: true } });
  if (!found) throw new NotFoundError("PartnerSavingsEntry", entryId);
  await prisma.partnerSavingsEntry.delete({ where: { id: entryId } });
}
