import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import {
  customerDebtsView,
  customerOfDebt,
  readCustomerDebtBody,
} from "@/app/api/v1/customers/[id]/debts/debts-view";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * PUT /api/v1/customer-debts/:id (same body as POST /customers/:id/debts) →
 * the customer's debts view. The amount can't go below what was already paid
 * (422).
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const customerId = await customerOfDebt(id);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  await container.customerDebts.update(id, readCustomerDebtBody(body));
  return NextResponse.json(await customerDebtsView(customerId));
});

/** DELETE /api/v1/customer-debts/:id → view. Its attachments go with it. */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const customerId = await customerOfDebt(id);
  await container.documents.deleteByOwner("CUSTOMER_DEBT", id);
  await container.customerDebts.delete(id);
  return NextResponse.json(await customerDebtsView(customerId));
});
