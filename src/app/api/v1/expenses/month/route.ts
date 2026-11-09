import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { currentMonthKey, isMonthKey } from "@/core/shared/month";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { monthItemsDto } from "../expense-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/expenses/month?month=YYYY-MM (default: this month in Brasília)
 * → {month, items, totals:{expected, paid, open}, pendingBefore:[{month, count,
 * amount}]}. Any staff.
 *
 * `items` = every bill of the month, already put together: each active fixed
 * cost from its start to its end (one item, or one per vehicle when billed per
 * vehicle), the installments of debts with a plan, and the one-offs. Each item:
 * {key, kind (FIXED|DEBT|ONE_OFF), month, supplier?, vehicle?, debt?
 * {id, label, kind, installment, installments}, description, expected, dueDate,
 * status (OPEN|PAID|PARTIAL|WAIVED), amount, paidAt, expense? {id, notes,
 * createdByName, updatedAt, documentCount}}. Nothing recorded = OPEN with
 * `expense: null`. A debt installment is paid through POST /debts/:id/payments.
 * `pendingBefore` = earlier months still open (newest first), so they don't
 * vanish when the month turns. No "overdue": just the due date.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const month = new URL(req.url).searchParams.get("month") || currentMonthKey();
  if (!isMonthKey(month)) {
    throw new ValidationError("Dados inválidos", { month: "Mês inválido" });
  }
  const result = await container.expenses.month(month);
  return NextResponse.json({ ...result, items: await monthItemsDto(result.items) });
});
