import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { deletePartnerExpense, updatePartnerExpense } from "@/infra/partners/partner-expense-source";
import { requirePartnerStaff } from "../../../../partners/partner-admin";
import { expenseBody, toExpenseInput } from "../body";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string; expenseId: string }> };

/** PUT /api/v1/partner-contracts/:id/expenses/:expenseId (same body as POST) → the expense. */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, expenseId } = await params;
  const input = expenseBody.parse(await readJsonBody(req));
  const contract = await container.partners.getContract(id);
  return NextResponse.json(await updatePartnerExpense(contract, expenseId, toExpenseInput(input)));
});

/** DELETE /api/v1/partner-contracts/:id/expenses/:expenseId → 204 (and its receipts). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, expenseId } = await params;
  await deletePartnerExpense(id, expenseId);
  return new NextResponse(null, { status: 204 });
});
