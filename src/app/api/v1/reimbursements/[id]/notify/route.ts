import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { notifyReimbursementPaid } from "@/lib/paid-notices";

export const OPTIONS = preflight;

/**
 * POST /api/v1/reimbursements/:id/notify → {notifiedAt, phone, files}. Tells the
 * customer on WhatsApp (bot's number, private) that the refund was paid, with
 * the receipts the team attached. 409 = not paid yet / no valid phone; 502 =
 * WhatsApp didn't take it. Called after the receipts are up; may be repeated.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await notifyReimbursementPaid(id));
});
