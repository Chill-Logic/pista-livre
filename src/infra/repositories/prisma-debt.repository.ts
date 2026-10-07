import type {
  Debt as DebtRow,
  DebtLender as DebtLenderRow,
  DebtPayment as DebtPaymentRow,
  PrismaClient,
} from "@prisma/client";
import {
  lendersLabel,
  type Debt,
  type DebtInterestBase,
  type DebtInterestMode,
  type DebtInterestPeriod,
  type DebtKind,
  type DebtLender,
  type DebtLenderType,
  type DebtPayment,
} from "@/core/debts/debt.entity";
import type {
  CreateDebtData,
  DebtPaymentWithLender,
  CreateDebtPaymentData,
  DebtRepository,
  UpdateDebtData,
} from "@/core/debts/debt.repository";

type RowWithPayments = DebtRow & {
  payments: DebtPaymentRow[];
  lenders: DebtLenderRow[];
};

function toLender(row: DebtLenderRow): DebtLender {
  return {
    id: row.id,
    type: row.type as DebtLenderType,
    customerId: row.customerId,
    supplierId: row.supplierId,
    userId: row.userId,
    name: row.name,
  };
}

function toPayment(row: DebtPaymentRow): DebtPayment {
  return {
    id: row.id,
    debtId: row.debtId,
    amount: row.amount.toNumber(),
    surcharge: row.surcharge.toNumber(),
    discount: row.discount.toNumber(),
    barcode: row.barcode,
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
    lenders: row.lenders.map(toLender),
    kind: row.kind as DebtKind,
    vehicleId: row.vehicleId,
    countsAsCost: row.countsAsCost,
    principal: row.principal.toNumber(),
    interestPercent: row.interestPercent ? row.interestPercent.toNumber() : null,
    interestPeriod: row.interestPeriod as DebtInterestPeriod,
    interestMode: row.interestMode as DebtInterestMode,
    interestBase: row.interestBase as DebtInterestBase,
    borrowedAt: row.borrowedAt,
    dueDate: row.dueDate,
    installments: row.installments,
    notes: row.notes,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    payments: row.payments.map(toPayment),
  };
}

/**
 * Pagamentos do mais recente para o mais antigo (como a tela mostra); credores
 * na ordem em que foram informados (o 1º é o principal na fala do dia a dia).
 */
const WITH_PAYMENTS = {
  payments: { orderBy: { paidAt: "desc" } },
  lenders: { orderBy: { createdAt: "asc" } },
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

  async listByVehicle(vehicleId: string): Promise<Debt[]> {
    const rows = await this.db.debt.findMany({
      where: { vehicleId },
      include: WITH_PAYMENTS,
      orderBy: { borrowedAt: "desc" },
    });
    return rows.map(toEntity);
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
        lenders: { create: data.lenders },
        kind: data.kind,
        vehicleId: data.vehicleId,
        countsAsCost: data.countsAsCost,
        principal: data.principal,
        interestPercent: data.interestPercent,
        interestPeriod: data.interestPeriod,
        interestMode: data.interestMode,
        interestBase: data.interestBase,
        borrowedAt: data.borrowedAt,
        dueDate: data.dueDate,
        installments: data.installments,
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
        // A lista enviada SUBSTITUI os credores (não é merge): editar é dizer
        // quem são, não acrescentar.
        lenders: { deleteMany: {}, create: data.lenders },
        kind: data.kind,
        vehicleId: data.vehicleId,
        countsAsCost: data.countsAsCost,
        principal: data.principal,
        interestPercent: data.interestPercent,
        interestPeriod: data.interestPeriod,
        interestMode: data.interestMode,
        interestBase: data.interestBase,
        borrowedAt: data.borrowedAt,
        dueDate: data.dueDate,
        installments: data.installments,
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
        surcharge: data.surcharge,
        discount: data.discount,
        barcode: data.barcode,
        paidAt: data.paidAt,
        notes: data.notes,
        createdByUserId: data.createdByUserId,
      },
    });
    return toPayment(row);
  }

  async findPaymentByBarcode(barcode: string): Promise<DebtPayment | null> {
    const row = await this.db.debtPayment.findFirst({
      where: { barcode },
      orderBy: { paidAt: "asc" }, // o PRIMEIRO pagamento é o que vale na mensagem
    });
    return row ? toPayment(row) : null;
  }

  async paymentsByIds(ids: string[]): Promise<DebtPaymentWithLender[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.debtPayment.findMany({
      where: { id: { in: [...new Set(ids)] } },
      include: { debt: { include: { lenders: { orderBy: { createdAt: "asc" } } } } },
    });
    return rows.map((row) => ({
      ...toPayment(row),
      lenderName: lendersLabel(row.debt.lenders),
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
