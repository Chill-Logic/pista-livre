import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/finance/delinquency → DelinquencyStats (local data, same as the
 * dashboard) + `overdueRate`: the gestão's "Taxa de inadimplência" in % —
 * overdue ÷ (overdue + to come due), by amount, 1 decimal.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const stats = await container.billing.getDelinquencyStats();
  const base = stats.overdue.amount + stats.pending.amount;
  const overdueRate = base > 0 ? Math.round((stats.overdue.amount / base) * 1000) / 10 : 0;
  return NextResponse.json({ ...stats, overdueRate });
});
