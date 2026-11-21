import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/finance/fine-review/:paymentId/discount → {status, amount,
 * appliedTo}. The fee charged above the rule goes back on the rental's next
 * rent charge: APPLIED (lowered now, `appliedTo`) or PENDING (the rent robot
 * emits it with the discount). Once per charge.
 */
export const POST = apiRoute<{ params: Promise<{ paymentId: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { paymentId } = await params;
  return NextResponse.json(await container.chargeDiscounts.discountNext(paymentId, staff.id));
});
