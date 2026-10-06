import type {
  Debt as DebtRow,
  DebtPayment as DebtPaymentRow,
  PrismaClient,
} from "@prisma/client";
import type {
  Debt,
  DebtInterestPeriod,
  DebtLenderType,
  DebtPayment,
} from "@/core/debts/debt.entity";
import type {
  CreateDebtData,
  DebtPaymentWithLender,
  CreateDebtPaymentData,
  DebtRepository,
  UpdateDebtData,
} from "@/core/debts/debt.repository";

type RowWithPayments = DebtRow & { payments: DebtPaymentRow[] };

function toPayment(row: DebtPaymentRow): DebtPayment {
  return {
    id: row.id,
    debtId: row.debtId,
    amount: row.amount.toNumber(),
    paidAt: row.paidAt,
    notes: row.notes,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
  };
}

function toEntity(row: RowWithPayments): Debt {
  return {
    id: row.id,
    companyId: row.companyId,
    lenderType: row.lenderType as DebtLenderType,
    lenderCustomerId: row.lenderCustomerId,
    lenderSupplierId: row.lenderSupplierId,
    lenderUserId: row.lenderUserId,
    lenderName: row.lenderName,
    principal: row.principal.toNumber(),
    interestPercent: row.interestPercent ? row.interestPercent.toNumber() : null,
    interestPeriod: row.interestPeriod as DebtInterestPeriod,
    borrowedAt: row.borrowedAt,
    dueDate: row.dueDate,
    notes: row.notes,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    payments: row.payments.map(toPayment),
  };
}

/** Pagamentos sempre do mais recente para o mais antigo (como a tela mostra). */
const WITH_PAYMENTS = {
  payments: { orderBy: { paidAt: "desc" } },
} as const;

export class PrismaDebtRepository implements DebtRepository {
  constructor(private readonly db: PrismaClient) {}

  async list(): Promise<Debt[]> {
    const rows = await this.db.debt.findMany({
      include: WITH_PAYMENTS,
      orderBy: { borrowedAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async findById(id: string): Promise<Debt | null> {
    const row = await this.db.debt.findUnique({
      where: { id },
      include: WITH_PAYMENTS,
    });
    return row ? toEntity(row) : null;
  }

  async byIds(ids: string[]): Promise<Debt[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.debt.findMany({
      where: { id: { in: [...new Set(ids)] } },
      include: WITH_PAYMENTS,
    });
    return rows.map(toEntity);
  }

  async create(data: CreateDebtData): Promise<Debt> {
    const row = await this.db.debt.create({
      data: {
        lenderType: data.lenderType,
        lenderCustomerId: data.lenderCustomerId,
        lenderSupplierId: data.lenderSupplierId,
        lenderUserId: data.lenderUserId,
        lenderName: data.lenderName,
        principal: data.principal,
        interestPercent: data.interestPercent,
        interestPeriod: data.interestPeriod,
        borrowedAt: data.borrowedAt,
        dueDate: data.dueDate,
        notes: data.notes,
        createdByUserId: data.createdByUserId,
      },
      include: WITH_PAYMENTS,
    });
    return toEntity(row);
  }

  async update(id: string, data: UpdateDebtData): Promise<Debt> {
    const row = await this.db.debt.update({
      where: { id },
      data: {
        lenderType: data.lenderType,
        lenderCustomerId: data.lenderCustomerId,
        lenderSupplierId: data.lenderSupplierId,
        lenderUserId: data.lenderUserId,
        lenderName: data.lenderName,
        principal: data.principal,
        interestPercent: data.interestPercent,
        interestPeriod: data.interestPeriod,
        borrowedAt: data.borrowedAt,
        dueDate: data.dueDate,
        notes: data.notes,
      },
      include: WITH_PAYMENTS,
    });
    return toEntity(row);
  }

  async delete(id: string): Promise<void> {
    // Os pagamentos saem junto (onDelete: Cascade) — não existe pagamento órfão.
    await this.db.debt.delete({ where: { id } });
  }

  async addPayment(data: CreateDebtPaymentData): Promise<DebtPayment> {
    const row = await this.db.debtPayment.create({
      data: {
        debtId: data.debtId,
        amount: data.amount,
        paidAt: data.paidAt,
        notes: data.notes,
        createdByUserId: data.createdByUserId,
      },
    });
    return toPayment(row);
  }

  async paymentsByIds(ids: string[]): Promise<DebtPaymentWithLender[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.debtPayment.findMany({
      where: { id: { in: [...new Set(ids)] } },
      include: { debt: { select: { lenderName: true } } },
    });
    return rows.map((row) => ({
      ...toPayment(row),
      lenderName: row.debt.lenderName,
    }));
  }

  async findPaymentById(id: string): Promise<DebtPayment | null> {
    const row = await this.db.debtPayment.findUnique({ where: { id } });
    return row ? toPayment(row) : null;
  }

  async deletePayment(id: string): Promise<void> {
    await this.db.debtPayment.delete({ where: { id } });
  }
}
