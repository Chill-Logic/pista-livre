import type {
  CustomerDebt as CustomerDebtRow,
  CustomerDebtPayment as CustomerDebtPaymentRow,
  PrismaClient,
} from "@prisma/client";
import type {
  CustomerDebt,
  CustomerDebtOrigin,
  CustomerDebtPayment,
} from "@/core/customer-debts/customer-debt.entity";
import type {
  CustomerDebtData,
  CustomerDebtRepository,
} from "@/core/customer-debts/customer-debt.repository";

function toEntity(row: CustomerDebtRow): CustomerDebt {
  return {
    id: row.id,
    customerId: row.customerId,
    origin: row.origin as CustomerDebtOrigin,
    description: row.description,
    amount: row.amount.toNumber(),
    incurredAt: row.incurredAt,
    startsAt: row.startsAt,
    notes: row.notes,
    maintenanceId: row.maintenanceId,
    expenseId: row.expenseId,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
  };
}

function toPayment(row: CustomerDebtPaymentRow): CustomerDebtPayment {
  return {
    id: row.id,
    debtId: row.debtId,
    amount: row.amount.toNumber(),
    paidAt: row.paidAt,
    notes: row.notes,
    createdAt: row.createdAt,
  };
}

export class PrismaCustomerDebtRepository implements CustomerDebtRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CustomerDebtData): Promise<CustomerDebt> {
    return toEntity(await this.db.customerDebt.create({ data }));
  }

  async update(
    id: string,
    data: Omit<CustomerDebtData, "customerId" | "createdByUserId" | "maintenanceId" | "expenseId">,
  ): Promise<CustomerDebt> {
    return toEntity(await this.db.customerDebt.update({ where: { id }, data }));
  }

  async findById(id: string): Promise<CustomerDebt | null> {
    const row = await this.db.customerDebt.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async byIds(ids: string[]): Promise<CustomerDebt[]> {
    if (!ids.length) return [];
    const rows = await this.db.customerDebt.findMany({ where: { id: { in: ids } } });
    return rows.map(toEntity);
  }

  async listByCustomer(customerId: string): Promise<CustomerDebt[]> {
    const rows = await this.db.customerDebt.findMany({
      where: { customerId },
      orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toEntity);
  }

  async delete(id: string): Promise<void> {
    await this.db.customerDebt.delete({ where: { id } });
  }

  async addPayment(data: {
    debtId: string;
    amount: number;
    paidAt: Date;
    notes: string | null;
    createdByUserId: string | null;
  }): Promise<CustomerDebtPayment> {
    return toPayment(await this.db.customerDebtPayment.create({ data }));
  }

  async findPayment(id: string): Promise<CustomerDebtPayment | null> {
    const row = await this.db.customerDebtPayment.findUnique({ where: { id } });
    return row ? toPayment(row) : null;
  }

  async listPayments(debtIds: string[]): Promise<CustomerDebtPayment[]> {
    if (!debtIds.length) return [];
    const rows = await this.db.customerDebtPayment.findMany({
      where: { debtId: { in: debtIds } },
      orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toPayment);
  }

  async deletePayment(id: string): Promise<void> {
    await this.db.customerDebtPayment.delete({ where: { id } });
  }
}
