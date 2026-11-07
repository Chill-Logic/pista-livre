import { NextResponse } from "next/server";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toDebtListDto } from "./debt-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/debts → the company's debts (what WE owe) + the summary card.
 * ?vehicleId= narrows to one vehicle's debts.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const vehicleId = new URL(req.url).searchParams.get("vehicleId") || undefined;
  const today = todayCalendarInBrasilia();
  const { debts, summary } = await container.debts.listWithSummary();
  const items = vehicleId ? debts.filter((d) => d.vehicleId === vehicleId) : debts;
  return NextResponse.json({
    summary,
    items: items.map((d) => toDebtListDto(d, today)),
  });
});
