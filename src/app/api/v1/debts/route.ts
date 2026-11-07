import { NextResponse } from "next/server";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { apiRoute, pageOf, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toDebtListDto } from "./debt-dto";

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
  return NextResponse.json({
    summary,
    ...page,
    items: page.items.map((d) => toDebtListDto(d, today)),
  });
});
