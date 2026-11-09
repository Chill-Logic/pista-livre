import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { expenseDetailDto } from "./expense-dto";
import { readExpenseBody } from "./expense-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/expenses {supplierId?, vehicleId?, month (YYYY-MM), description?,
 * amount, status (OPEN|PAID|WAIVED), paidAt? (YYYY-MM-DD, required when PAID),
 * notes?} → 201 + the expense. IK. Any staff (admin or agent).
 * - Fixed cost (supplierId): records what happened to that month — any month,
 *   past included. `vehicleId` is required when the cost is billed per vehicle
 *   and ignored otherwise. The month already recorded → 409 `fields.month`.
 * - One-off (no supplierId): `description` required, `vehicleId` optional.
 * Bookkeeping only: nothing is paid by the system. Receipts: POST /documents
 * ownerType=EXPENSE with the expense id.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return idempotent(req, staff.id, async () => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const expense = await container.expenses.create(readExpenseBody(body), staff.id);
    return NextResponse.json(await expenseDetailDto(expense), { status: 201 });
  }, apiErrorResponse);
});
