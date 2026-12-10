import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { expenseDetailDto } from "../expense-dto";
import { readExpenseBody } from "../expense-write";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/expenses/:id → the expense + receipts. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await expenseDetailDto(await container.expenses.getById(id)));
});

/**
 * PUT /api/v1/expenses/:id {amount, status, paidAt?, notes?, description?,
 * month?, vehicleId?, paymentMethod?, paymentCardId?, currency?,
 * foreignAmount?} → the expense. A fixed cost's record stays on its
 * cost/vehicle/month/currency (those fields are ignored); a one-off can change
 * them. No `paymentMethod` in the body keeps the recorded one.
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const expense = await container.expenses.update(id, readExpenseBody(body));
  return NextResponse.json(await expenseDetailDto(expense));
});

/** DELETE /api/v1/expenses/:id → 204 (receipts go with it). The month goes back to open. */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.expenses.delete(id); // 404
  await container.documents.deleteByOwner("EXPENSE", id);
  return new Response(null, { status: 204 });
});
