/**
 * The partner's expenses the company paid (IPVA paid late, a fine of his —
 * contract 2.4): lançadas direto no contrato, they come off the payout whose
 * window has the payment day. Tied to a vehicle of the contract and,
 * optionally, to the rental of that vehicle. Used by the API routes and the
 * AI tools — no `next/*`.
 */
import { prisma } from "@/infra/db/prisma";
import { container } from "@/infra/container";
import { NotFoundError, ValidationError } from "@/core/shared/errors";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import type { PartnerContract } from "@/core/partners/partner.entity";
import type { PayoutExpense } from "@/core/partners/partner-payout";

export interface PartnerExpenseInput {
  vehicleId: string;
  rentalId: string | null;
  description: string;
  amount: number;
  /** YYYY-MM-DD. */
  paidAt: string;
  notes: string | null;
}

export interface PartnerExpenseView {
  id: string;
  vehicleId: string;
  vehicle: string;
  rentalId: string | null;
  rentalCode: string | null;
  customerName: string | null;
  description: string;
  amount: number;
  paidAt: string;
  notes: string | null;
  createdAt: Date;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

async function rows(contractId: string, id?: string) {
  const list = await prisma.partnerContractExpense.findMany({
    where: { contractId, ...(id ? { id } : {}) },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
  });
  const rentalIds = [...new Set(list.map((e) => e.rentalId).filter((x): x is string => !!x))];
  const vehicleIds = [...new Set(list.map((e) => e.vehicleId))];
  const [rentals, vehicles] = await Promise.all([
    rentalIds.length
      ? prisma.rental.findMany({ where: { id: { in: rentalIds } }, select: { id: true, code: true, customer: { select: { name: true } } } })
      : [],
    prisma.vehicle.findMany({
      where: { id: { in: vehicleIds } },
      select: { id: true, plate: true, year: true, model: { select: { name: true, brand: { select: { name: true } } } } },
    }),
  ]);
  const rentalBy = new Map(rentals.map((r) => [r.id, r]));
  const vehicleBy = new Map(vehicles.map((v) => [v.id, v]));
  return list.map((e): PartnerExpenseView => {
    const r = e.rentalId ? rentalBy.get(e.rentalId) : null;
    const v = vehicleBy.get(e.vehicleId);
    return {
      id: e.id,
      vehicleId: e.vehicleId,
      vehicle: v ? `${v.model.brand.name} ${v.model.name} ${v.year} · ${v.plate}` : "Veículo",
      rentalId: e.rentalId,
      rentalCode: r?.code ?? null,
      customerName: r?.customer.name ?? null,
      description: e.description,
      amount: e.amount.toNumber(),
      paidAt: day(e.paidAt),
      notes: e.notes,
      createdAt: e.createdAt,
    };
  });
}

/** Every expense of the contract, newest first. */
export async function listPartnerExpenses(contractId: string): Promise<PartnerExpenseView[]> {
  return rows(contractId);
}

/** The expenses as the payout calculation reads them. */
export async function payoutExpenses(contractId: string): Promise<PayoutExpense[]> {
  return (await rows(contractId)).map((e) => ({
    id: e.id,
    vehicleId: e.vehicleId,
    rentalId: e.rentalId,
    rentalCode: e.rentalCode,
    customerName: e.customerName,
    description: e.description,
    amount: e.amount,
    paidAt: new Date(`${e.paidAt}T00:00:00Z`),
  }));
}

async function validate(contract: PartnerContract, input: PartnerExpenseInput) {
  const description = input.description.trim();
  if (!description) throw new ValidationError("Informe a descrição da despesa", { description: "Obrigatório" });
  if (description.length > 200) throw new ValidationError("Descrição longa demais (até 200 caracteres)", { description: "Até 200 caracteres" });
  const amount = Math.round(input.amount * 100) / 100;
  if (!(amount > 0)) throw new ValidationError("Informe o valor pago", { amount: "Maior que zero" });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paidAt)) throw new ValidationError("Data do pagamento inválida", { paidAt: "Data inválida" });
  const paidAt = new Date(`${input.paidAt}T00:00:00Z`);
  if (paidAt > todayCalendarInBrasilia()) throw new ValidationError("A data do pagamento não pode ser no futuro", { paidAt: "No futuro" });
  if (input.paidAt < contract.startDate) {
    throw new ValidationError("A despesa foi paga antes do início do contrato", { paidAt: "Antes do contrato" });
  }
  if (!contract.vehicles.some((v) => v.vehicleId === input.vehicleId)) {
    throw new ValidationError("O veículo não é deste contrato", { vehicleId: "Fora do contrato" });
  }
  if (input.rentalId) {
    const rental = await prisma.rental.findUnique({ where: { id: input.rentalId }, select: { vehicleId: true } });
    if (!rental) throw new ValidationError("Locação não encontrada", { rentalId: "Não encontrada" });
    // A rental's expense is necessarily of that rental's vehicle.
    if (rental.vehicleId !== input.vehicleId) {
      throw new ValidationError("A locação é de outro veículo", { rentalId: "De outro veículo" });
    }
  }
  return { description, amount, paidAt, notes: input.notes?.trim() || null, vehicleId: input.vehicleId, rentalId: input.rentalId || null };
}

export async function createPartnerExpense(contract: PartnerContract, input: PartnerExpenseInput, userId: string | null): Promise<PartnerExpenseView> {
  const data = await validate(contract, input);
  const row = await prisma.partnerContractExpense.create({ data: { ...data, contractId: contract.id, createdByUserId: userId } });
  return (await rows(contract.id, row.id))[0];
}

export async function updatePartnerExpense(contract: PartnerContract, expenseId: string, input: PartnerExpenseInput): Promise<PartnerExpenseView> {
  const existing = await prisma.partnerContractExpense.findFirst({ where: { id: expenseId, contractId: contract.id }, select: { id: true } });
  if (!existing) throw new NotFoundError("PartnerContractExpense", expenseId);
  const data = await validate(contract, input);
  await prisma.partnerContractExpense.update({ where: { id: expenseId }, data });
  return (await rows(contract.id, expenseId))[0];
}

/** Deletes the expense and its receipts. */
export async function deletePartnerExpense(contractId: string, expenseId: string): Promise<void> {
  const existing = await prisma.partnerContractExpense.findFirst({ where: { id: expenseId, contractId }, select: { id: true } });
  if (!existing) throw new NotFoundError("PartnerContractExpense", expenseId);
  await container.documents.deleteByOwner("PARTNER_EXPENSE", expenseId);
  await prisma.partnerContractExpense.delete({ where: { id: expenseId } });
}

/** Receipts of the expenses (PARTNER_EXPENSE documents), by expense id. */
export async function expenseReceipts(expenseIds: string[]) {
  if (!expenseIds.length) return new Map<string, Awaited<ReturnType<typeof container.documents.listByOwnerIds>>>();
  const docs = await container.documents.listByOwnerIds("PARTNER_EXPENSE", expenseIds);
  const by = new Map<string, typeof docs>();
  for (const d of docs) by.set(d.ownerId, [...(by.get(d.ownerId) ?? []), d]);
  return by;
}
