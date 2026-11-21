import { NextResponse } from "next/server";
import { LATE_FEE_RULES } from "@/core/payments/payment.entity";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/settings/billing-rules → the late-fee rules every new charge
 * uses (and the contract clause reads): fine %, interest % a month, from when,
 * and the daily-rent exemption. Fixed in code for now; read-only on the screen.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(LATE_FEE_RULES);
});
