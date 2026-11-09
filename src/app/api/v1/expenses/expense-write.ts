import type { ExpenseInput } from "@/core/expenses/expense.dto";

const optString = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

/** JSON body → the core input (the schema says what's missing). */
export function readExpenseBody(body: Record<string, unknown>): ExpenseInput {
  return {
    supplierId: optString(body.supplierId),
    vehicleId: optString(body.vehicleId),
    month: typeof body.month === "string" ? body.month : "",
    description: optString(body.description),
    amount: (body.amount ?? NaN) as number,
    status: body.status as never,
    paidAt: optString(body.paidAt),
    notes: optString(body.notes),
  };
}
