import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { closeTicket } from "@/lib/support/tickets";
import { toDetail, visibleTicket } from "../../../support-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/support/tickets/:id/close {note?, farewell?} → closed (RESOLVED).
 * farewell (default true): the Estagiário sends the goodbye to the customer. The
 * next message from the customer opens a new protocol with the Estagiário.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await visibleTicket(id, staff.id);
  const body = (await readJsonBody(req)) as { note?: unknown; farewell?: unknown };
  const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 1000) : null;
  const ticket = await closeTicket(id, { reason: "RESOLVED", userId: staff.id, note, farewell: body.farewell !== false });
  return NextResponse.json(await toDetail(ticket, staff.id));
});
