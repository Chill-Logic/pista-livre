import type { Currency, ExpensePaymentMethod } from "../shared/currency";
import type { Expense, ExpenseStatus, ExpenseWithRefs } from "./expense.entity";

export interface ExpenseData {
  supplierId: string | null;
  vehicleId: string | null;
  competence: Date;
  description: string | null;
  amount: number;
  status: ExpenseStatus;
  paidAt: Date | null;
  notes: string | null;
  currency: Currency;
  foreignAmount: number | null;
  exchangeRate: number | null;
  paymentMethod: ExpensePaymentMethod | null;
  paymentCardId: string | null;
}

export interface ExpenseRepository {
  create(data: ExpenseData, createdByUserId: string | null): Promise<Expense>;
  update(id: string, data: ExpenseData): Promise<Expense>;
  delete(id: string): Promise<void>;
  findById(id: string): Promise<ExpenseWithRefs | null>;
  findByIds(ids: string[]): Promise<ExpenseWithRefs[]>;
  /** The record of a fixed cost's month (vehicle null = the single bill). */
  findForMonth(
    supplierId: string,
    vehicleId: string | null,
    competence: Date,
  ): Promise<Expense | null>;
  /** Every expense whose month is up to `competence` (inclusive). */
  listUntil(competence: Date): Promise<ExpenseWithRefs[]>;
  listBySupplier(supplierId: string): Promise<ExpenseWithRefs[]>;
  countBySupplier(supplierId: string): Promise<number>;
}
