import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { loadBalances } from "../balances-dto";

export const OPTIONS = preflight;

/** GET /api/v1/finance/balances → {asaas, bank, consolidated} (null = indisponível). */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(await loadBalances());
});
