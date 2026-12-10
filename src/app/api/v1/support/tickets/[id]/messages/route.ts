import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { prisma } from "@/infra/db/prisma";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { sendStaffMessage } from "@/lib/support/tickets";
import { actionableTicket, toDetail } from "../../../support-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/support/tickets/:id/messages {text} → the ticket. Sent by the
 * bot's number through the bridge; answering a ticket not with this person
 * takes it (409 when it is someone else's). The bridge failing = 502
 * PROVIDER_ERROR, and the message stays on the ticket as FAILED.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await actionableTicket(id, staff);
  const body = (await readJsonBody(req)) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) throw new ValidationError("Escreva a mensagem", { text: "Escreva a mensagem" });
  if (text.length > 4000) throw new ValidationError("Mensagem longa demais", { text: "Até 4.000 caracteres" });
  await sendStaffMessage(id, staff.id, text);
  const ticket = await prisma.supportTicket.findUniqueOrThrow({ where: { id } });
  return NextResponse.json(await toDetail(ticket, staff));
});
