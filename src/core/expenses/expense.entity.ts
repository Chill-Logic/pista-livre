import type { Currency, ExpensePaymentMethod } from "../shared/currency";

export const EXPENSE_STATUSES = ["OPEN", "PAID", "WAIVED"] as const;
/** OPEN = the bill exists and wasn't paid; WAIVED = no bill this month. */
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

/**
 * A recorded expense: one month of a fixed cost (paid, open or waived) or a
 * one-off spend (supplierId null + description). Bookkeeping only — the money
 * leaves outside the system; this just says it did (or that it's still due).
 */
export interface Expense {
  id: string;
  supplierId: string | null;
  /** The vehicle of a PER_VEHICLE bill, or the one a one-off refers to. */
  vehicleId: string | null;
  /** The month it refers to (1st, midnight UTC). */
  competence: Date;
  /** One-off: what it was. Fixed cost: null (the name comes from the cost). */
  description: string | null;
  /** The bill's amount IN REAIS (what was paid, or what's still due). */
  amount: number;
  /** Currency of the bill. Foreign: `foreignAmount` is the value in it. */
  currency: Currency;
  foreignAmount: number | null;
  /** Reais per unit that actually left (amount ÷ foreignAmount). */
  exchangeRate: number | null;
  /** How it was paid (null = not told) and, by card, which one. */
  paymentMethod: ExpensePaymentMethod | null;
  paymentCardId: string | null;
  status: ExpenseStatus;
  /** Payment day (calendar date) — only when PAID. */
  paidAt: Date | null;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface VehicleRef {
  id: string;
  plate: string;
  label: string;
}

/** Expense + what the screens show next to it. */
export interface ExpenseWithRefs extends Expense {
  supplierName: string | null;
  vehicle: VehicleRef | null;
  createdByName: string | null;
}
