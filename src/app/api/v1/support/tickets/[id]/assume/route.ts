import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { assume } from "@/lib/support/tickets";
import { toDetail, visibleTicket } from "../../../support-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/support/tickets/:id/assume → the ticket, now with this person:
 * the bot goes quiet in this chat and the team is told (group, per settings).
 * With someone else already → 409; closed → 409.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await visibleTicket(id, staff.id);
  const ticket = await assume(id, staff.id);
  return NextResponse.json(await toDetail(ticket, staff.id));
});
