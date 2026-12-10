import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { createPartnerExpense, expenseReceipts, listPartnerExpenses } from "@/infra/partners/partner-expense-source";
import { requirePartnerStaff } from "../../../partners/partner-admin";
import { expenseBody, toExpenseInput } from "./body";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/partner-contracts/:id/expenses → {items}: the partner's
 * expenses the company paid (IPVA, fines…), newest first, with receipts.
 * Each one comes off the payout whose window has `paidAt` (contract 2.4).
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  await container.partners.getContract(id);
  const items = await listPartnerExpenses(id);
  const receipts = await expenseReceipts(items.map((e) => e.id));
  return NextResponse.json({ items: items.map((e) => ({ ...e, documents: (receipts.get(e.id) ?? []).map(toDocumentDto) })) });
});

/**
 * POST /api/v1/partner-contracts/:id/expenses {vehicleId, rentalId?,
 * description, amount, paidAt: "AAAA-MM-DD", notes?} → 201 the expense.
 * RECORDS an expense paid outside the system (moves no money). Receipts:
 * POST /documents with ownerType PARTNER_EXPENSE.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requirePartnerStaff(req);
  const { id } = await params;
  const input = expenseBody.parse(await readJsonBody(req));
  const contract = await container.partners.getContract(id);
  const expense = await createPartnerExpense(contract, toExpenseInput(input), staff.id);
  return NextResponse.json(expense, { status: 201 });
});
