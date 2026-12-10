import { NextResponse } from "next/server";
import { totalGivable } from "@/core/payments/fine-review";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/finance/fine-review → {items}: charges with a late fee above the
 * rule (2%). `review.kind` "open" = still open (adjust the fee); "paid" = paid
 * late with the higher fee, `review.excess` = what goes back as a discount on
 * the next rent charge; `discount` = the one already given (PENDING waits for
 * the next charge, APPLIED landed on `appliedPaymentId`). `givable` per item =
 * what can be given back now (0 = nothing to act on); `totalGivable` = their
 * sum ("Dar todos").
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const items = await container.chargeDiscounts.list();
  return NextResponse.json({ items, totalGivable: totalGivable(items) });
});
