import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toDetail, visibleTicket } from "../../support-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/support/tickets/:id → the conversation: messages (with the
 * files), timeline, the customer's rentals and earlier tickets of the chat.
 * Someone else's assumed ticket → 404 (private to who took it).
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await toDetail(await visibleTicket(id, staff.id), staff.id));
});
