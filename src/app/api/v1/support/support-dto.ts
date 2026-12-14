import type { Prisma, SupportTicket } from "@prisma/client";
import {
  SUPPORT_CLOSE_REASON_LABEL,
  SUPPORT_STATUS_LABEL,
  SUPPORT_TOPICS,
  type SupportCloseReason,
  type SupportStatus,
} from "@/core/support/support-ticket";
import { NotFoundError } from "@/core/shared/errors";
import { canonicalPhone } from "@/core/shared/phone";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { RENTAL_STATUS_LABELS } from "@/lib/labels";
import { canAct, canSee, visibleToWhere, type SupportViewer } from "@/lib/support/tickets";
import { ConflictError } from "@/core/shared/errors";

/** The event types as the timeline says them. */
const EVENT_LABEL: Record<string, string> = {
  OPENED: "Atendimento aberto",
  ESCALATED: "Pediu para falar com a equipe",
  ASSUMED: "Atendimento assumido",
  RETURNED: "Devolvido ao Livrinho",
  CLOSED: "Atendimento encerrado",
  REQUESTED: "Livrinho montou um pedido",
  CONFIRMED: "Cliente confirmou o pedido",
  CANCELLED: "Cliente desistiu do pedido",
  TOOL: "Livrinho consultou",
};

export const STATUS_FILTERS: Record<string, Prisma.SupportTicketWhereInput> = {
  waiting: { status: "WAITING_TEAM" },
  // "Meus atendimentos": mine, or taken from the bot's phone (nobody's in particular).
  // Filled per viewer in `statusFilter` (an admin sees everyone's HUMAN ones under "Todos").
  human: { status: "HUMAN" },
  // Everything the Estagiário handled on its own (open with it, or closed without
  // anyone of the team taking it): visible to the whole team, to evaluate it.
  bot: { assignedUserId: null, status: { in: ["BOT", "CLOSED"] } },
  closed: { status: "CLOSED" },
  open: { status: { not: "CLOSED" } },
  all: {},
};

/** The tab's filter for this person ("Meus atendimentos" = theirs, even for an admin). */
export function statusFilter(key: string, viewerId: string): Prisma.SupportTicketWhereInput {
  if (key === "human") return { status: "HUMAN", OR: [{ assignedUserId: viewerId }, { assignedUserId: null }] };
  return STATUS_FILTERS[key] ?? STATUS_FILTERS.open;
}

const topicsOf = (keys: string[]) => keys.map((topic) => ({ topic, label: SUPPORT_TOPICS[topic] ?? topic }));

async function namesOf(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

async function customersOf(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map();
  const rows = await prisma.customer.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((c) => [c.id, c.name]));
}

const person = (id: string | null, names: Map<string, string>) =>
  id ? { id, name: names.get(id) ?? "Usuário removido" } : null;

/** Many tickets at once (the list), with their last message. */
/** Partners by canonical phone, for the tickets without a customer. */
async function partnersOf(phones: string[]): Promise<Map<string, { id: string; name: string }>> {
  if (!phones.length) return new Map();
  const rows = await prisma.partner.findMany({ where: { phone: { not: null } }, select: { id: true, name: true, phone: true } });
  const out = new Map<string, { id: string; name: string }>();
  for (const p of rows) {
    const key = canonicalPhone(p.phone);
    if (key && !out.has(key)) out.set(key, { id: p.id, name: p.name });
  }
  return out;
}

export async function toListItems(tickets: SupportTicket[]) {
  const lastByTicket = new Map(
    (
      await Promise.all(
        tickets.map((t) =>
          prisma.supportMessage.findFirst({ where: { ticketId: t.id }, orderBy: { createdAt: "desc" } }),
        ),
      )
    )
      .filter((m): m is NonNullable<typeof m> => !!m)
      .map((m) => [m.ticketId, m]),
  );
  const users = await namesOf([...tickets.map((t) => t.assignedUserId), ...[...lastByTicket.values()].map((m) => m.userId)]);
  const customers = await customersOf(tickets.map((t) => t.customerId));
  const partners = await partnersOf(tickets.filter((t) => !t.customerId).map((t) => t.phone));
  return tickets.map((t) => {
    const last = lastByTicket.get(t.id);
    return {
      id: t.id,
      protocol: t.protocol,
      status: t.status as SupportStatus,
      statusLabel: SUPPORT_STATUS_LABEL[t.status as SupportStatus] ?? t.status,
      phone: t.phone,
      contactName: t.contactName,
      customer: t.customerId ? { id: t.customerId, name: customers.get(t.customerId) ?? "Cliente removido" } : null,
      /** Not a customer but a partner (payout notices): the screen says "Parceiro", not "Sem cadastro". */
      partner: t.customerId ? null : (partners.get(canonicalPhone(t.phone) ?? "") ?? null),
      assignedUser: person(t.assignedUserId, users),
      openedAt: t.openedAt,
      lastMessageAt: t.lastMessageAt,
      escalatedAt: t.escalatedAt,
      escalationReason: t.escalationReason,
      lastMessage: last
        ? {
            author: last.author,
            authorName: last.author === "STAFF" ? (last.userId ? (users.get(last.userId) ?? null) : null) : null,
            text: last.text.slice(0, 200),
            createdAt: last.createdAt,
          }
        : null,
      topics: topicsOf(t.topics),
    };
  });
}

/** One ticket for whoever is looking: someone else's assumed ticket doesn't exist for them (an admin sees it). */
export async function visibleTicket(id: string, viewer: SupportViewer) {
  const ticket = await prisma.supportTicket.findUnique({ where: { id } });
  if (!ticket || !canSee(ticket, viewer)) throw new NotFoundError("SupportTicket", id);
  return ticket;
}

/** A ticket this person may act on: visible AND not someone else's (an admin only reads those). */
export async function actionableTicket(id: string, viewer: SupportViewer) {
  const ticket = await visibleTicket(id, viewer);
  if (!canAct(ticket, viewer.id)) {
    throw new ConflictError("Este atendimento está com outra pessoa da equipe: você pode ler, mas só quem assumiu responde.");
  }
  return ticket;
}

/** The open conversation: messages (with files), timeline, the customer's rentals and earlier tickets. */
export async function toDetail(ticket: SupportTicket, viewer: SupportViewer) {
  const [item] = await toListItems([ticket]);
  const [messages, events, docs] = await Promise.all([
    prisma.supportMessage.findMany({ where: { ticketId: ticket.id }, orderBy: { createdAt: "asc" }, take: 500 }),
    prisma.supportTicketEvent.findMany({ where: { ticketId: ticket.id }, orderBy: { createdAt: "asc" }, take: 500 }),
    container.documents.listByOwnerIds("SUPPORT_TICKET", [ticket.id]),
  ]);
  const docById = new Map(docs.map((d) => [d.id, d]));
  const users = await namesOf([
    ...messages.map((m) => m.userId),
    ...events.map((e) => e.userId),
    ticket.closedByUserId,
  ]);
  const rentals = ticket.customerId ? await container.rentals.listByCustomer(ticket.customerId) : [];
  const previous = await prisma.supportTicket.findMany({
    where: { AND: [{ chatId: ticket.chatId, id: { not: ticket.id } }, visibleToWhere(viewer)] },
    orderBy: { openedAt: "desc" },
    take: 10,
    select: { id: true, protocol: true, status: true, openedAt: true, closedAt: true },
  });
  return {
    ...item,
    /** Someone else's (an admin looking): read only — no reply box, no actions. */
    readOnly: !canAct(ticket, viewer.id),
    firstBotReplyAt: ticket.firstBotReplyAt,
    assignedAt: ticket.assignedAt,
    firstStaffReplyAt: ticket.firstStaffReplyAt,
    closedAt: ticket.closedAt,
    closeReason: ticket.closeReason as SupportCloseReason | null,
    closeReasonLabel: ticket.closeReason ? (SUPPORT_CLOSE_REASON_LABEL[ticket.closeReason as SupportCloseReason] ?? ticket.closeReason) : null,
    closeNote: ticket.closeNote,
    closedBy: person(ticket.closedByUserId, users),
    rentals: rentals.map((r) => ({
      id: r.id,
      code: r.code,
      status: r.status,
      statusLabel: RENTAL_STATUS_LABELS[r.status] ?? r.status,
      vehicleLabel: `${r.vehicle.brand} ${r.vehicle.model} ${r.vehicle.year}`,
      plate: r.vehicle.plate,
    })),
    messages: messages.map((m) => ({
      id: m.id,
      author: m.author,
      // STAFF without a user = typed on the bot's phone.
      authorName:
        m.author === "STAFF"
          ? m.userId
            ? (users.get(m.userId) ?? null)
            : null
          : m.author === "BOT"
            ? "Livrinho Assistente"
            : null,
      text: m.text,
      createdAt: m.createdAt,
      delivery: m.delivery,
      error: m.error,
      attachments: m.attachmentIds
        .map((id) => docById.get(id))
        .filter((d): d is NonNullable<typeof d> => !!d)
        .map((d) => ({ id: d.id, fileName: d.filename, contentType: d.contentType, url: d.url })),
    })),
    events: events.map((e) => ({
      id: e.id,
      type: e.type,
      label: EVENT_LABEL[e.type] ?? e.type,
      userName: e.userId ? (users.get(e.userId) ?? null) : null,
      createdAt: e.createdAt,
      data: (e.data as Record<string, unknown> | null) ?? null,
    })),
    previous: previous.map((p) => ({
      id: p.id,
      protocol: p.protocol,
      status: p.status as SupportStatus,
      statusLabel: SUPPORT_STATUS_LABEL[p.status as SupportStatus] ?? p.status,
      openedAt: p.openedAt,
      closedAt: p.closedAt,
    })),
  };
}
