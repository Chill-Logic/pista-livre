import type { Prisma, SupportTicket } from "@prisma/client";
import {
  asksAnythingElse,
  durationLabel,
  farewellText,
  formatProtocol,
  protocolDayKey,
  protocolSequence,
  signedStaffText,
  staleCloseReason,
  unreadCustomerMessageIds,
  type SupportCloseReason,
  type SupportStatus,
} from "@/core/support/support-ticket";
import { calendarPartsInBrasilia } from "@/core/shared/date";
import { ConflictError, NotFoundError, ProviderError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";

/**
 * The support tickets (WhatsApp): open/continue, messages, assume, return,
 * close, and the notices that go with each step. The rules (when it closes,
 * the protocol, the SLA) are pure in `core/support/support-ticket.ts`.
 */

export type SupportAuthor = "CUSTOMER" | "BOT" | "STAFF" | "SYSTEM";
export type Ticket = SupportTicket;

const ticketUrl = (id: string) => `/gestao/atendimento?id=${id}`;

export { canAct, canSee, visibleToWhere, type SupportViewer } from "@/core/support/support-ticket";

/** The screens (list, open conversation, numbers) reload. */
function publish(ticket: Pick<SupportTicket, "id" | "status">): void {
  container.eventBus.publish({ type: "support.updated", payload: { ticketId: ticket.id, status: ticket.status } });
}

export async function logEvent(
  ticketId: string,
  type: string,
  opts: { userId?: string | null; data?: Prisma.InputJsonValue } = {},
): Promise<void> {
  await prisma.supportTicketEvent.create({
    data: { ticketId, type, userId: opts.userId ?? null, ...(opts.data !== undefined ? { data: opts.data } : {}) },
  });
}

/** "Willamys (LOC-SKU3E1BK)" / "Contato sem cadastro (21 9…)". */
async function whoLabel(ticket: Pick<SupportTicket, "customerId" | "contactName" | "phone">): Promise<string> {
  if (ticket.customerId) {
    const customer = await prisma.customer.findUnique({
      where: { id: ticket.customerId },
      select: { name: true, rentals: { where: { status: "ACTIVE" }, select: { code: true }, take: 2 } },
    });
    if (customer) {
      const codes = customer.rentals.map((r) => r.code).join(", ");
      return codes ? `${customer.name} (${codes})` : customer.name;
    }
  }
  const name = ticket.contactName?.trim();
  return `${name ? `${name}, ` : ""}número sem cadastro (${ticket.phone})`;
}

async function userName(id: string | null): Promise<string | null> {
  if (!id) return null;
  return (await prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
}

/** Next protocol of the day (Brasília). Two at the same instant: the unique index decides, we retry. */
async function createWithProtocol(data: Omit<Prisma.SupportTicketUncheckedCreateInput, "protocol">, now: Date) {
  const p = calendarPartsInBrasilia(now);
  const day = protocolDayKey(`${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`);
  for (let attempt = 0; attempt < 5; attempt++) {
    const last = await prisma.supportTicket.findFirst({
      where: { protocol: { startsWith: `${day}-` } },
      orderBy: { protocol: "desc" },
      select: { protocol: true },
    });
    const protocol = formatProtocol(day, (last ? protocolSequence(last.protocol) : 0) + 1);
    try {
      return await prisma.supportTicket.create({ data: { ...data, protocol, openedAt: now, lastMessageAt: now } });
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002") throw error;
    }
  }
  throw new ConflictError("Não consegui gerar o protocolo do atendimento. Tente de novo.");
}

/** The bot's latest message on the ticket (what the customer is answering), or null. */
export async function lastBotText(ticketId: string): Promise<string | null> {
  const last = await prisma.supportMessage.findFirst({
    where: { ticketId, author: { in: ["BOT", "STAFF", "CUSTOMER"] } },
    orderBy: { createdAt: "desc" },
    select: { author: true, text: true },
  });
  return last?.author === "BOT" ? last.text : null;
}

/** The Livrinho solved it and asked "mais alguma coisa?", and nobody wrote since. */
async function wrappingUp(ticketId: string): Promise<boolean> {
  const text = await lastBotText(ticketId);
  return !!text && asksAnythingElse(text);
}

/**
 * The open ticket of this conversation, or a new one. One gone stale (2 h with
 * the bot, 24 h with the team) is closed first, so the next message is a new protocol.
 */
export async function openOrContinue(
  input: {
    clientId: string | null;
    chatId: string;
    phone: string;
    contactName: string | null;
    customerId: string | null;
    /** SYSTEM = the bot started it with a notice (paid refund/payout): stays with the bot. */
    openedBy: "CUSTOMER" | "STAFF" | "SYSTEM";
  },
  now = new Date(),
): Promise<{ ticket: Ticket; isNew: boolean }> {
  let open = await prisma.supportTicket.findFirst({
    where: { chatId: input.chatId, status: { not: "CLOSED" } },
    orderBy: { openedAt: "desc" },
  });
  // A notice went to "<phone>@s.whatsapp.net" and the answer came from the real chat (an @lid): same conversation.
  if (!open && input.openedBy === "CUSTOMER") {
    const notice = await prisma.supportTicket.findFirst({
      where: { phone: input.phone, openedBy: "SYSTEM", status: { not: "CLOSED" } },
      orderBy: { openedAt: "desc" },
    });
    if (notice) open = await prisma.supportTicket.update({ where: { id: notice.id }, data: { chatId: input.chatId } });
  }
  if (open) {
    const reason = staleCloseReason(
      {
        status: open.status as SupportStatus,
        lastMessageAt: open.lastMessageAt,
        wrappingUp: open.status === "BOT" && (await wrappingUp(open.id)),
      },
      now,
    );
    if (!reason) {
      // The customer registered meanwhile, or the WhatsApp name changed: keep it fresh.
      if ((input.customerId && !open.customerId) || (input.contactName && input.contactName !== open.contactName)) {
        const ticket = await prisma.supportTicket.update({
          where: { id: open.id },
          data: { customerId: open.customerId ?? input.customerId, contactName: input.contactName ?? open.contactName },
        });
        return { ticket, isNew: false };
      }
      return { ticket: open, isNew: false };
    }
    await closeTicket(open.id, { reason, userId: null, note: null, notify: false }, now);
  }
  const ticket = await createWithProtocol(
    {
      clientId: input.clientId,
      chatId: input.chatId,
      phone: input.phone,
      contactName: input.contactName,
      customerId: input.customerId,
      openedBy: input.openedBy,
      status: input.openedBy === "STAFF" ? "HUMAN" : "BOT",
    },
    now,
  );
  await logEvent(ticket.id, "OPENED", { data: { by: input.openedBy } });
  publish(ticket);
  return { ticket, isNew: true };
}

/** A message already stored with this WhatsApp id (the bridge retried): don't count it twice. */
export async function messageByExternalId(ticketId: string, externalId: string | null) {
  if (!externalId) return null;
  return prisma.supportMessage.findFirst({ where: { ticketId, externalId } });
}

/** Stores a message and moves the ticket's clocks and counters. */
export async function addMessage(
  ticketId: string,
  msg: {
    author: SupportAuthor;
    text: string;
    userId?: string | null;
    externalId?: string | null;
    attachmentIds?: string[];
    delivery?: "SENT" | "FAILED" | null;
    error?: string | null;
  },
  now = new Date(),
) {
  const message = await prisma.supportMessage.create({
    data: {
      ticketId,
      author: msg.author,
      text: msg.text.slice(0, 8000),
      userId: msg.userId ?? null,
      externalId: msg.externalId ?? null,
      attachmentIds: msg.attachmentIds ?? [],
      delivery: msg.delivery ?? null,
      error: msg.error ?? null,
      createdAt: now,
    },
  });
  const current = await prisma.supportTicket.findUniqueOrThrow({ where: { id: ticketId } });
  const data: Prisma.SupportTicketUpdateInput = { lastMessageAt: now };
  if (msg.author === "CUSTOMER") {
    data.customerMessages = { increment: 1 };
    data.lastCustomerMessageAt = now;
  } else if (msg.author === "BOT") {
    data.botMessages = { increment: 1 };
    // A notice the bot sent first (paid refund/payout) is not a reply: only after the customer wrote.
    if (!current.firstBotReplyAt && current.customerMessages > 0) data.firstBotReplyAt = now;
  } else if (msg.author === "STAFF" && msg.delivery !== "FAILED") {
    data.staffMessages = { increment: 1 };
    if (!current.firstStaffReplyAt) data.firstStaffReplyAt = now;
  }
  const ticket = await prisma.supportTicket.update({ where: { id: ticketId }, data });
  publish(ticket);
  return message;
}

/** A subject the bot dealt with (for the report): once per ticket. */
export async function addTopic(ticketId: string, topic: string): Promise<void> {
  const t = await prisma.supportTicket.findUnique({ where: { id: ticketId }, select: { topics: true } });
  if (!t || t.topics.includes(topic)) return;
  await prisma.supportTicket.update({ where: { id: ticketId }, data: { topics: { push: topic } } });
}

/**
 * The customer asked for the team (or the number has no registration): the
 * ticket waits, the team is told (bell, push and the group, per settings).
 * Already with someone or already waiting: nothing new.
 */
export async function escalate(ticketId: string, reason: string, now = new Date()): Promise<Ticket> {
  const ticket = await prisma.supportTicket.findUniqueOrThrow({ where: { id: ticketId } });
  if (ticket.status === "WAITING_TEAM" || ticket.status === "HUMAN" || ticket.status === "CLOSED") return ticket;
  const updated = await prisma.supportTicket.update({
    where: { id: ticketId },
    data: {
      status: "WAITING_TEAM",
      escalatedAt: now,
      escalationReason: reason.slice(0, 500),
      assignedUserId: null,
      assignedAt: null,
      topics: ticket.topics.includes("equipe") ? undefined : { push: "equipe" },
    },
  });
  await logEvent(ticketId, "ESCALATED", { data: { reason } });
  publish(updated);
  const who = await whoLabel(updated);
  await container.notifications
    .notify({
      type: "support.requested",
      title: "Atendimento solicitado",
      body: updated.customerId
        ? `${who} pediu para falar com a equipe no WhatsApp do Livrinho. Motivo: ${reason}. Protocolo ${updated.protocol}.`
        : `${who} escreveu para o WhatsApp do Livrinho e precisa de alguém da equipe (${reason.toLowerCase()}). Protocolo ${updated.protocol}.`,
      url: ticketUrl(ticketId),
      dedupKey: `support-requested:${ticketId}:${now.getTime()}`,
    })
    .catch((e) => console.warn("[support] aviso de atendimento não saiu:", (e as Error).message));
  return updated;
}

/**
 * Someone of the team takes it (screen, or writing from the bot's phone —
 * then `userId` is null: we don't know who). The bot goes quiet in this chat.
 */
export async function assume(ticketId: string, userId: string | null, now = new Date(), via: "screen" | "phone" = "screen") {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new NotFoundError("SupportTicket", ticketId);
  if (ticket.status === "CLOSED") throw new ConflictError("Este atendimento já foi encerrado.");
  if (ticket.status === "HUMAN" && (ticket.assignedUserId === userId || (!userId && via === "phone"))) return ticket;
  // Assumed is private to who took it: nobody takes it over (the phone keeps the owner).
  if (ticket.status === "HUMAN" && ticket.assignedUserId && ticket.assignedUserId !== userId) {
    if (via === "phone") return ticket;
    throw new ConflictError("Este atendimento já está com outra pessoa da equipe.");
  }
  const updated = await prisma.supportTicket.update({
    where: { id: ticketId },
    data: { status: "HUMAN", assignedUserId: userId, assignedAt: now, pendingAction: undefined },
  });
  await logEvent(ticketId, "ASSUMED", { userId, data: { via, from: ticket.assignedUserId } });
  publish(updated);
  const name = (await userName(userId)) ?? "Alguém da equipe (pelo celular do Livrinho)";
  const waited = ticket.escalatedAt ? `, ${durationLabel((now.getTime() - ticket.escalatedAt.getTime()) / 60_000)} depois do pedido` : "";
  await container.notifications
    .notify({
      type: "support.assumed",
      title: "Atendimento assumido",
      body: `${name} assumiu o atendimento de ${await whoLabel(updated)}${waited}. Protocolo ${updated.protocol}.`,
      url: ticketUrl(ticketId),
      dedupKey: `support-assumed:${ticketId}:${now.getTime()}`,
      ...(userId ? { exceptUserIds: [userId] } : {}),
    })
    .catch((e) => console.warn("[support] aviso de assumido não saiu:", (e as Error).message));
  return updated;
}

/** Back to the bot, same protocol (the team is done but the chat goes on). */
export async function returnToBot(ticketId: string, userId: string, now = new Date()) {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new NotFoundError("SupportTicket", ticketId);
  if (ticket.status === "CLOSED") throw new ConflictError("Este atendimento já foi encerrado.");
  const updated = await prisma.supportTicket.update({
    where: { id: ticketId },
    // Back with the Estagiário = back in everyone's list (only an assumed ticket is private).
    data: { status: "BOT", assignedUserId: null, lastMessageAt: now },
  });
  await logEvent(ticketId, "RETURNED", { userId });
  publish(updated);
  return updated;
}

/**
 * Closes the ticket. RESOLVED (by someone of the team, from any status — also
 * while the Livrinho has it) tells the team; the automatic ones are silent.
 */
export async function closeTicket(
  ticketId: string,
  opts: { reason: SupportCloseReason; userId: string | null; note: string | null; notify?: boolean; farewell?: boolean },
  now = new Date(),
) {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new NotFoundError("SupportTicket", ticketId);
  if (ticket.status === "CLOSED") return ticket;
  const updated = await prisma.supportTicket.update({
    where: { id: ticketId },
    data: {
      status: "CLOSED",
      closedAt: now,
      closedByUserId: opts.userId,
      closeReason: opts.reason,
      closeNote: opts.note?.slice(0, 1000) ?? null,
      pendingAction: undefined,
    },
  });
  await logEvent(ticketId, "CLOSED", { userId: opts.userId, data: { reason: opts.reason, note: opts.note } });
  publish(updated);
  // The Estagiário says goodbye when the team closes. A failure never undoes the
  // close: the message stays on the ticket marked FAILED, with the reason.
  if (opts.farewell && opts.reason === "RESOLVED") {
    const text = farewellText(now);
    try {
      const { messageId } = await container.whatsapp.sendDirect(ticket.phone, text, ticket.chatId);
      await addMessage(ticketId, { author: "BOT", text, externalId: messageId, delivery: "SENT" }, now);
    } catch (error) {
      await addMessage(ticketId, { author: "BOT", text, delivery: "FAILED", error: (error as Error).message?.slice(0, 300) ?? "Falha ao enviar" }, now);
    }
  }
  if (opts.notify !== false && opts.reason === "RESOLVED") {
    const name = (await userName(opts.userId)) ?? "A equipe";
    await container.notifications
      .notify({
        type: "support.closed",
        title: "Atendimento encerrado",
        body: `${name} encerrou o atendimento de ${await whoLabel(updated)} (duração ${durationLabel((now.getTime() - ticket.openedAt.getTime()) / 60_000)}). Protocolo ${updated.protocol}.`,
        url: ticketUrl(ticketId),
        dedupKey: `support-closed:${ticketId}`,
        ...(opts.userId ? { exceptUserIds: [opts.userId] } : {}),
      })
      .catch((e) => console.warn("[support] aviso de encerrado não saiu:", (e as Error).message));
  }
  return updated;
}

/** The job: closes what went stale (the list and the numbers stay true without new messages). */
export async function closeStaleTickets(now = new Date()): Promise<number> {
  const open = await prisma.supportTicket.findMany({
    where: { status: { not: "CLOSED" } },
    select: { id: true, status: true, lastMessageAt: true },
  });
  let closed = 0;
  for (const t of open) {
    const reason = staleCloseReason(
      { status: t.status as SupportStatus, lastMessageAt: t.lastMessageAt, wrappingUp: t.status === "BOT" && (await wrappingUp(t.id)) },
      now,
    );
    if (!reason) continue;
    await closeTicket(t.id, { reason, userId: null, note: null, notify: false }, now);
    closed++;
  }
  return closed;
}

/**
 * A reply of the team through the screen: sent by the bot's number. Writing
 * on a ticket not with the team takes it (that is what answering means).
 * The message is kept even when the bridge fails (FAILED + the reason).
 */
export async function sendStaffMessage(ticketId: string, userId: string, text: string, now = new Date()) {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new NotFoundError("SupportTicket", ticketId);
  if (ticket.status === "CLOSED") throw new ConflictError("Este atendimento já foi encerrado.");
  if (ticket.status !== "HUMAN" || ticket.assignedUserId !== userId) await assume(ticketId, userId, now);
  try {
    // Goes out signed ("*Karina, disse:*"); the ticket keeps the plain text (the screen shows who).
    const signed = signedStaffText(await userName(userId), text);
    const { messageId } = await container.whatsapp.sendDirect(ticket.phone, signed, ticket.chatId);
    await addMessage(ticketId, { author: "STAFF", userId, text, externalId: messageId, delivery: "SENT" }, now);
  } catch (error) {
    await addMessage(
      ticketId,
      { author: "STAFF", userId, text, delivery: "FAILED", error: (error as Error).message?.slice(0, 300) ?? "Falha ao enviar" },
      now,
    );
    // Always "the WhatsApp didn't take it" (502): the message is on the ticket, marked with the reason.
    throw new ProviderError(`A mensagem não saiu pelo WhatsApp: ${(error as Error).message ?? "falha ao enviar"}`);
  }
}

/**
 * Someone of the team opened the conversation: the customer's unanswered
 * messages get the blue ticks (never when they merely arrive). Best effort —
 * a bridge hiccup only costs the ticks. → how many were marked.
 */
export async function markTicketRead(ticketId: string): Promise<number> {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket || ticket.status === "CLOSED") return 0;
  const recent = await prisma.supportMessage.findMany({
    where: { ticketId },
    orderBy: { createdAt: "desc" },
    take: 60,
    select: { author: true, externalId: true, delivery: true },
  });
  const ids = unreadCustomerMessageIds(recent.reverse());
  if (!ids.length) return 0;
  try {
    await container.whatsapp.markRead(ticket.phone, ticket.chatId, ids);
    return ids.length;
  } catch (e) {
    console.warn("[support] leitura não marcada:", (e as Error).message);
    return 0;
  }
}

/**
 * "digitando…" for the customer while someone of the team writes on the
 * screen. Typing doesn't take the ticket (only sending does). Best effort.
 */
export async function staffTyping(ticketId: string, typing: boolean): Promise<void> {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket || ticket.status === "CLOSED") return;
  try {
    await container.whatsapp.presence(ticket.phone, ticket.chatId, typing ? "typing" : "stopped");
  } catch (e) {
    console.warn("[support] digitando não enviado:", (e as Error).message);
  }
}
