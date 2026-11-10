import type { ExpenseInput } from "@/core/expenses/expense.dto";

const optString = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

const optNumber = (v: unknown): number | null =>
  v == null || v === "" ? null : (v as number);

/**
 * JSON body → the core input (the schema says what's missing). A body without
 * `paymentMethod` leaves it undefined: the service then uses the fixed cost's
 * (new record) or keeps the recorded one (edit).
 */
export function readExpenseBody(body: Record<string, unknown>): ExpenseInput {
  return {
    currency: (typeof body.currency === "string" ? body.currency : "BRL") as never,
    foreignAmount: optNumber(body.foreignAmount),
    ...("paymentMethod" in body
      ? {
          paymentMethod: (body.paymentMethod ?? null) as never,
          paymentCardId: optString(body.paymentCardId),
        }
      : {}),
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
