import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** GET /api/v1/finance/delinquency → DelinquencyStats (local data, same as the dashboard). */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(await container.billing.getDelinquencyStats());
});
