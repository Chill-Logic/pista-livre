import { NextResponse } from "next/server";
import { FOREIGN_CURRENCIES } from "@/core/shared/currency";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/exchange-rates → {items:[{currency (USD|EUR), rate (R$ per 1,
 * selling), quotedAt, source (BCB_PTAX|AWESOMEAPI), fetchedAt}]}. Refreshed
 * from the source when older than 6 h; offline, the last good one stays. A
 * currency never quoted is left out.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const rates = await container.exchangeRates.rates();
  return NextResponse.json({
    items: FOREIGN_CURRENCIES.flatMap((c) => (rates[c] ? [rates[c]] : [])),
  });
});
