import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** POST /api/v1/finance/fine-review/:paymentId/adjust → open charge's fee lowered to the rule (Asaas too). */
export const POST = apiRoute<{ params: Promise<{ paymentId: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { paymentId } = await params;
  await container.chargeDiscounts.adjustOpen(paymentId);
  return NextResponse.json({ ok: true });
});
