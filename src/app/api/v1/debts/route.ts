import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { apiRoute, pageOf, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toDebtListDto } from "./debt-dto";
import { debtDetailDto } from "./debt-detail";
import { readDebtBody } from "./debt-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/debts?vehicleId=&page=&pageSize= → { summary, items, total, page,
 * pageSize }: the company's debts (what WE owe), paged. `summary` (the card)
 * always covers ALL debts — not the page, not the vehicle filter.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const vehicleId = url.searchParams.get("vehicleId") || undefined;
  const today = todayCalendarInBrasilia();
  const { debts, summary } = await container.debts.listWithSummary();
  const items = vehicleId ? debts.filter((d) => d.vehicleId === vehicleId) : debts;
  const page = pageOf(items, url);
  // Attachments of the page's debts in one query (the list shows the count).
  const docs = await container.documents.listByOwnerIds("DEBT", page.items.map((d) => d.id));
  return NextResponse.json({
    summary,
    ...page,
    items: page.items.map((d) => ({
      ...toDebtListDto(d, today),
      paymentCount: d.payments.length,
      documentCount: docs.filter((x) => x.ownerId === d.id).length,
    })),
  });
});

/**
 * POST /api/v1/debts {lenders[{type (CUSTOMER|SUPPLIER|USER|OTHER),
 * customerId?|supplierId?|userId? (registered) | name? (OTHER)}], kind
 * (LOAN|FINANCING|OTHER), vehicleId?, countsAsCost, principal, interestPercent?,
 * interestPeriod (TOTAL|MONTHLY|YEARLY), interestMode (SIMPLE|COMPOUND),
 * interestBase (PRINCIPAL|OUTSTANDING), borrowedAt, dueDate?, installments,
 * notes?} → 201 detail (GET /debts/:id). What WE borrowed — no gateway is
 * touched. The lender's name is resolved from the register; repeated lender →
 * 422; installments > 1 needs `dueDate` (the 1st falls on it); countsAsCost
 * needs `dueDate`. Attachments: POST /documents ownerType=DEBT.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const debt = await container.debts.create(
    readDebtBody(await readJsonBody(req)),
    staff.id,
  );
  return NextResponse.json(await debtDetailDto(debt.id), { status: 201 });
});
