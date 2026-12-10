import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { UnauthorizedError, ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight, staffByPhone, verifyServiceRequest } from "@/lib/api-v1";
import { addMessage, assume, messageByExternalId, openOrContinue } from "@/lib/support/tickets";
import { prisma } from "@/infra/db/prisma";
import { customerByPhone } from "@/lib/support/support-chat";

export const OPTIONS = preflight;

/**
 * POST /api/v1/support/whatsapp/outbound {chatId, messageId, text, contactName?}
 * — signed by the bridge, `x-acting-phone` = the CUSTOMER's number. Someone
 * typed on the bot's phone (or WhatsApp Web) in a private chat: that's a
 * person of the team talking, so the ticket goes to HUMAN (the bot stops
 * answering over them) and the message is kept. Who typed is unknown: the
 * ticket keeps its owner if it had one. A chat with someone of the team is
 * not a ticket → ignored. → {ok, ticketId|null}.
 */
export const POST = apiRoute(async (req) => {
  const service = await verifyServiceRequest(req);
  if (!service) throw new UnauthorizedError("Só a ponte do WhatsApp chama esta rota");
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const chatId = typeof body.chatId === "string" ? body.chatId : "";
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const messageId = typeof body.messageId === "string" ? body.messageId.slice(0, 200) : null;
  if (!chatId || !service.phone) throw new ValidationError("chatId e telefone são obrigatórios");
  if (await staffByPhone(service.phone)) return NextResponse.json({ ok: true, ticketId: null });

  const existing = await prisma.supportTicket.findFirst({
    where: { chatId, status: { not: "CLOSED" } },
    orderBy: { openedAt: "desc" },
    select: { id: true },
  });
  if (existing && (await messageByExternalId(existing.id, messageId))) {
    return NextResponse.json({ ok: true, ticketId: existing.id });
  }
  const who = await customerByPhone(service.phone);
  const { ticket } = await openOrContinue({
    clientId: service.clientId,
    chatId,
    phone: service.phone.replace(/\D/g, ""),
    contactName: null,
    customerId: typeof who === "object" ? who.id : null,
    openedBy: "STAFF",
  });
  await addMessage(ticket.id, { author: "STAFF", userId: null, text: text || "[mensagem sem texto]", externalId: messageId, delivery: "SENT" });
  if (ticket.status !== "HUMAN") await assume(ticket.id, null, new Date(), "phone");
  return NextResponse.json({ ok: true, ticketId: ticket.id });
});
