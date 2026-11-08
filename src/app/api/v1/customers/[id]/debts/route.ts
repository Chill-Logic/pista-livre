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
 * SETTLEMENT|OTHER), description?, amount, incurredAt, startsAt, notes?} → 201
 * view. Attachments (the customer can read them): POST /documents
 * ownerType=CUSTOMER_DEBT.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await container.customers.getById(id); // 404
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  await container.customerDebts.create(id, readCustomerDebtBody(body), staff.id);
  return NextResponse.json(await customerDebtsView(id), { status: 201 });
});
