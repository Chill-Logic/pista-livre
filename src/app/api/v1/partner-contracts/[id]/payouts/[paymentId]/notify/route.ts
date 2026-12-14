import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { notifyPartnerPayout } from "@/lib/paid-notices";
import { requirePartnerStaff } from "../../../../../partners/partner-admin";

export const OPTIONS = preflight;

/**
 * POST /api/v1/partner-contracts/:id/payouts/:paymentId/notify → {notifiedAt,
 * phone, files}. Tells the partner on WhatsApp (bot's number, private): the
 * value, the statement PDF of each month the payout closed and its receipts.
 * 409 = partner without a valid phone; 502 = WhatsApp didn't take it.
 */
export const POST = apiRoute<{ params: Promise<{ id: string; paymentId: string }> }>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, paymentId } = await params;
  const contract = await container.partners.getContract(id);
  return NextResponse.json(await notifyPartnerPayout(contract, paymentId));
});
