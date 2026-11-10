import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  Expense,
  ExpenseStatus,
  ExpenseWithRefs,
} from "@/core/expenses/expense.entity";
import type {
  ExpenseData,
  ExpenseRepository,
} from "@/core/expenses/expense.repository";
import type { Currency, ExpensePaymentMethod } from "@/core/shared/currency";

const WITH_REFS = {
  supplier: { select: { name: true } },
  vehicle: { include: { model: { include: { brand: true } } } },
} satisfies Prisma.ExpenseInclude;

type ExpenseRow = Prisma.ExpenseGetPayload<Record<string, never>>;
type ExpenseRefsRow = Prisma.ExpenseGetPayload<{ include: typeof WITH_REFS }>;

function toExpense(r: ExpenseRow): Expense {
  return {
    id: r.id,
    supplierId: r.supplierId,
    vehicleId: r.vehicleId,
    competence: r.competence,
    description: r.description,
    amount: r.amount.toNumber(),
    status: r.status as ExpenseStatus,
    paidAt: r.paidAt,
    notes: r.notes,
    currency: r.currency as Currency,
    foreignAmount: r.foreignAmount?.toNumber() ?? null,
    exchangeRate: r.exchangeRate?.toNumber() ?? null,
    paymentMethod: r.paymentMethod as ExpensePaymentMethod | null,
    paymentCardId: r.paymentCardId,
    createdByUserId: r.createdByUserId,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export class PrismaExpenseRepository implements ExpenseRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: ExpenseData, createdByUserId: string | null): Promise<Expense> {
    const row = await this.db.expense.create({ data: { ...data, createdByUserId } });
    return toExpense(row);
  }

  async update(id: string, data: ExpenseData): Promise<Expense> {
    const row = await this.db.expense.update({ where: { id }, data });
    return toExpense(row);
  }

  async delete(id: string): Promise<void> {
    await this.db.expense.delete({ where: { id } });
  }

  async findById(id: string): Promise<ExpenseWithRefs | null> {
    const row = await this.db.expense.findUnique({ where: { id }, include: WITH_REFS });
    return row ? (await this.withRefs([row]))[0] : null;
  }

  async findByIds(ids: string[]): Promise<ExpenseWithRefs[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.expense.findMany({
      where: { id: { in: ids } },
      include: WITH_REFS,
    });
    return this.withRefs(rows);
  }

  async findForMonth(
    supplierId: string,
    vehicleId: string | null,
    competence: Date,
  ): Promise<Expense | null> {
    const row = await this.db.expense.findFirst({
      where: { supplierId, vehicleId, competence },
    });
    return row ? toExpense(row) : null;
  }

  async listUntil(competence: Date): Promise<ExpenseWithRefs[]> {
    const rows = await this.db.expense.findMany({
      where: { competence: { lte: competence } },
      include: WITH_REFS,
      orderBy: [{ competence: "asc" }, { createdAt: "asc" }],
    });
    return this.withRefs(rows);
  }

  async listBySupplier(supplierId: string): Promise<ExpenseWithRefs[]> {
    const rows = await this.db.expense.findMany({
      where: { supplierId },
      include: WITH_REFS,
      orderBy: [{ competence: "asc" }, { createdAt: "asc" }],
    });
    return this.withRefs(rows);
  }

  countBySupplier(supplierId: string): Promise<number> {
    return this.db.expense.count({ where: { supplierId } });
  }

  // `createdByUserId` has no FK (like the debts'): names resolved in one query.
  private async withRefs(rows: ExpenseRefsRow[]): Promise<ExpenseWithRefs[]> {
    const userIds = [
      ...new Set(rows.flatMap((r) => (r.createdByUserId ? [r.createdByUserId] : []))),
    ];
    const users = userIds.length
      ? await this.db.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true },
        })
      : [];
    const names = new Map(users.map((u) => [u.id, u.name]));
    return rows.map((r) => ({
      ...toExpense(r),
      supplierName: r.supplier?.name ?? null,
      vehicle: r.vehicle
        ? {
            id: r.vehicle.id,
            plate: r.vehicle.plate,
            label: `${r.vehicle.model.brand.name} ${r.vehicle.model.name}`,
          }
        : null,
      createdByName: r.createdByUserId ? (names.get(r.createdByUserId) ?? null) : null,
    }));
  }
}
