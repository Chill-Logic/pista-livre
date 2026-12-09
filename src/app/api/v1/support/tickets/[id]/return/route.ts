import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { returnToBot } from "@/lib/support/tickets";
import { toDetail, visibleTicket } from "../../../support-dto";

export const OPTIONS = preflight;

/** POST /api/v1/support/tickets/:id/return → back to the Estagiário, same protocol (visible to everyone again). */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await visibleTicket(id, staff.id);
  const ticket = await returnToBot(id, staff.id);
  return NextResponse.json(await toDetail(ticket, staff.id));
});
