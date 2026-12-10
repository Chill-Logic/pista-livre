import { NextResponse } from "next/server";
import { apiRoute, preflight } from "@/lib/api-v1";
import { deletePartnerPayout } from "@/infra/partners/partner-account-source";
import { requirePartnerStaff } from "../../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string; paymentId: string }> };

/**
 * DELETE /api/v1/partner-contracts/:id/payouts/:paymentId → 204. Removes a
 * payout recorded by mistake (and its receipts); the months it closed reopen.
 * 409 while a later month is closed by another payment (delete that first).
 */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, paymentId } = await params;
  await deletePartnerPayout(id, paymentId);
  return new NextResponse(null, { status: 204 });
});
