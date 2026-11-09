import { lendersLabel } from "../debts/debt.entity";
import type { DebtService } from "../debts/debt.service";
import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import { monthKeyOf, monthStart, type MonthKey } from "../shared/month";
import { todayCalendarInBrasilia } from "../shared/date";
import type { SupplierRepository } from "../suppliers/supplier.repository";
import type { Supplier } from "../suppliers/supplier.entity";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import { expenseSchema, type ExpenseInput, type ExpenseValues } from "./expense.dto";
import type { ExpenseWithRefs } from "./expense.entity";
import {
  monthItems,
  monthTotals,
  pendingBefore,
  supplierMonths,
  type MonthContext,
  type MonthItem,
  type MonthTotals,
  type PendingMonth,
  type SupplierMonth,
} from "./expense-month";
import type { ExpenseData, ExpenseRepository } from "./expense.repository";

export interface ExpenseMonth {
  month: MonthKey;
  items: MonthItem[];
  totals: MonthTotals;
  /** Earlier months that still have something open (newest first). */
  pendingBefore: PendingMonth[];
}

/** The month's bills (fixed costs, debt installments, one-offs) + records. */
export class ExpenseService {
  constructor(
    private readonly repo: ExpenseRepository,
    private readonly suppliers: SupplierRepository,
    private readonly debts: DebtService,
    private readonly vehicles: VehicleRepository,
  ) {}

  async getById(id: string): Promise<ExpenseWithRefs> {
    const expense = await this.repo.findById(id);
    if (!expense) throw new NotFoundError("Expense", id);
    return expense;
  }

  async month(month: MonthKey, reference: Date = new Date()): Promise<ExpenseMonth> {
    const ctx = await this.context(month, reference);
    const items = monthItems(ctx, month);
    return {
      month,
      items,
      totals: monthTotals(items),
      pendingBefore: pendingBefore(ctx, month),
    };
  }

  async supplierHistory(supplierId: string, reference: Date = new Date()): Promise<SupplierMonth[]> {
    const supplier = await this.supplierOrFail(supplierId);
    const [links, expenses] = await Promise.all([
      this.suppliers.listLinksBySupplier(supplierId),
      this.repo.listBySupplier(supplierId),
    ]);
    return supplierMonths(supplier, links, expenses, reference);
  }

  byIds(ids: string[]): Promise<ExpenseWithRefs[]> {
    return this.repo.findByIds(ids);
  }

  countBySupplier(supplierId: string): Promise<number> {
    return this.repo.countBySupplier(supplierId);
  }

  async create(input: ExpenseInput, userId: string | null): Promise<ExpenseWithRefs> {
    const data = await this.toData(expenseSchema.parse(input));
    if (data.supplierId) {
      const existing = await this.repo.findForMonth(data.supplierId, data.vehicleId, data.competence);
      if (existing) {
        throw new ConflictError("Este mês já tem lançamento. Edite o que já existe.", {
          month: "Este mês já tem lançamento",
        });
      }
    }
    const created = await this.repo.create(data, userId);
    return this.getById(created.id);
  }

  /**
   * Edits what happened (amount, situation, day, notes). A fixed cost's
   * record stays on its cost/vehicle/month — moving it would collide with the
   * slot it lands on; a one-off can change month, vehicle and description.
   */
  async update(id: string, input: ExpenseInput): Promise<ExpenseWithRefs> {
    const current = await this.getById(id);
    const values = expenseSchema.parse(
      current.supplierId
        ? {
            ...input,
            supplierId: current.supplierId,
            vehicleId: current.vehicleId,
            month: monthKeyOf(current.competence),
          }
        : { ...input, supplierId: null },
    );
    const data = current.supplierId
      ? { ...(await this.toData(values, true)), vehicleId: current.vehicleId, competence: current.competence }
      : await this.toData(values);
    await this.repo.update(id, data);
    return this.getById(id);
  }

  async delete(id: string): Promise<void> {
    await this.getById(id);
    await this.repo.delete(id);
  }

  private async supplierOrFail(id: string): Promise<Supplier> {
    const supplier = await this.suppliers.findById(id);
    if (!supplier) throw new NotFoundError("Supplier", id);
    return supplier;
  }

  /** Validated values → row, checking the cost/vehicle exist and fit. */
  private async toData(values: ExpenseValues, keepVehicle = false): Promise<ExpenseData> {
    if (values.paidAt && values.paidAt.getTime() > todayCalendarInBrasilia().getTime()) {
      throw new ValidationError("Dados inválidos", { paidAt: "O pagamento não pode ser no futuro" });
    }
    let vehicleId = values.vehicleId;
    if (values.supplierId && !keepVehicle) {
      const supplier = await this.suppliers.findById(values.supplierId);
      if (!supplier) {
        throw new ValidationError("Dados inválidos", { supplierId: "Custo fixo não encontrado" });
      }
      const perVehicle = supplier.scope === "VEHICLE" && supplier.billing === "PER_VEHICLE";
      if (perVehicle && !vehicleId) {
        throw new ValidationError("Dados inválidos", {
          vehicleId: "Este custo é cobrado por veículo: escolha o veículo",
        });
      }
      if (!perVehicle) vehicleId = null; // one bill: the record has no vehicle
    }
    if (vehicleId && !keepVehicle && !(await this.vehicles.findById(vehicleId))) {
      throw new ValidationError("Dados inválidos", { vehicleId: "Veículo não encontrado" });
    }
    return {
      supplierId: values.supplierId,
      vehicleId,
      competence: monthStart(values.month),
      description: values.supplierId ? null : values.description,
      amount: values.amount,
      status: values.status,
      paidAt: values.paidAt,
      notes: values.notes,
    };
  }

  private async context(month: MonthKey, reference: Date): Promise<MonthContext> {
    const [suppliers, links, expenses, debts] = await Promise.all([
      this.suppliers.list(),
      this.suppliers.listAllLinks(),
      this.repo.listUntil(monthStart(month)),
      this.debts.list(),
    ]);
    // Only debts with a plan have installments to show.
    const planned = debts.filter((d) => d.dueDate);
    const vehicleIds = [...new Set(planned.flatMap((d) => (d.vehicleId ? [d.vehicleId] : [])))];
    const vehicles = new Map(
      (vehicleIds.length ? await this.vehicles.findByIds(vehicleIds) : []).map((v) => [
        v.id,
        { id: v.id, plate: v.plate, label: `${v.brand.name} ${v.model.name}` },
      ]),
    );
    return {
      suppliers,
      links,
      expenses,
      debts: planned.map((debt) => ({
        debt,
        label: lendersLabel(debt.lenders),
        vehicle: debt.vehicleId ? (vehicles.get(debt.vehicleId) ?? null) : null,
      })),
      today: todayCalendarInBrasilia(reference),
    };
  }
}
