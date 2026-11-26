import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { customerDebtsView, readCustomerDebtBody } from "./debts-view";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/customers/:id/debts → {customerId, totalBalance, weeklyShare,
 * items[{id, origin, description, amount, incurredAt, startsAt, notes,
 * paidFromRent, paidDirect, balance, settledAt, payments[], documents[]}]}.
 * What the customer owes US (claim, damages, fine…), paid down by the debt
 * share of the rent (oldest debt first, each from its `startsAt`) + direct
 * payments.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await customerDebtsView(id));
});

/**
 * POST /api/v1/customers/:id/debts {origin (CLAIM|DAMAGES|TRAFFIC_FINE|
 * SETTLEMENT|OTHER), description?, amount, incurredAt, startsAt, notes?,
 * maintenanceId?, expenseId? (the cost of ours being passed on)} → 201
 * view. Attachments (the customer can read them): POST /documents
 * ownerType=CUSTOMER_DEBT.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await container.customers.getById(id); // 404
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const input = readCustomerDebtBody(body);
  // The source must exist (404 with the right name, not a FK error).
  if (input.maintenanceId) await container.maintenances.getById(input.maintenanceId);
  if (input.expenseId) await container.expenses.getById(input.expenseId);
  await container.customerDebts.create(id, input, staff.id);
  return NextResponse.json(await customerDebtsView(id), { status: 201 });
});
