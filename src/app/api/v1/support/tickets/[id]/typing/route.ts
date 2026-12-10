import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { canAct, staffTyping } from "@/lib/support/tickets";
import { visibleTicket } from "../../../support-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/support/tickets/:id/typing {typing: boolean} → {ok}. The
 * screen pings while someone writes (every few seconds) and says when they
 * stop; the customer sees "digitando…". Doesn't take the ticket.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const ticket = await visibleTicket(id, staff);
  const body = (await req.json().catch(() => ({}))) as { typing?: unknown };
  if (canAct(ticket, staff.id)) await staffTyping(id, body.typing !== false);
  return NextResponse.json({ ok: true });
});
