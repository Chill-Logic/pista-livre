import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { markTicketRead } from "@/lib/support/tickets";
import { visibleTicket } from "../../../support-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/support/tickets/:id/read → {read}. Someone opened the
 * conversation on the screen: the customer's unanswered messages get the
 * blue ticks on WhatsApp.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await visibleTicket(id, staff.id);
  return NextResponse.json({ read: await markTicketRead(id) });
});
