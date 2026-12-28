import type { Prisma } from "@prisma/client";
import {
  ANYTHING_ELSE,
  MENU_MARKER,
  asksAnythingElse,
  botAwaitsAnswer,
  closesConversation,
  farewellText,
  MENU_OPTIONS,
  asksForTeam,
  isGreeting,
  menuChoice,
  menuText,
  withNumberedMenu,
  yesNo,
} from "@/core/support/support-ticket";
import { canonicalPhone } from "@/core/shared/phone";
import { isRealCustomer } from "@/core/customers/counts-in-metrics";
import { isDomainError } from "@/core/shared/errors";
import { runAgent } from "@/infra/ai/agent/run-agent";
import type { AgentHistoryItem } from "@/infra/ai/agent/agent";
import { allowsReimbursement, isRentalClosed } from "@/core/rentals/rental.entity";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { loadAiAttachments, sniffAttachmentType } from "@/lib/ai-tools/attachments";
import { hitRateLimit } from "@/lib/rate-limit";
import { ASK_TEAM_TOOL, CLOSE_TOOL, CUSTOMER_TOOLS, type CustomerToolContext } from "./customer-tools";
import {
  addMessage,
  addTopic,
  closeTicket,
  escalate,
  lastBotText,
  messageByExternalId,
  openOrContinue,
  type Ticket,
} from "./tickets";

/**
 * The Estagiário for CUSTOMERS on WhatsApp (the same bot number the team
 * uses). The backend owns the conversation: every message is stored on the
 * ticket (protocol), the history comes from there, and when someone of the
 * team has the ticket the bot stays quiet (`silent`) and only stores.
 */

export interface CustomerChatInput {
  clientId: string;
  phone: string;
  chatId: string;
  contactName: string | null;
  messageId: string | null;
  text: string;
  files: { name: string; base64: string }[];
  /** The voice note itself (private chat): kept on the ticket to be played; `text` is its transcription. */
  audio?: { base64: string; mimeType: string | null; seconds: number | null } | null;
}

export type CustomerChatReply = { reply: string; silent?: undefined } | { reply: ""; silent: true };

const SILENT: CustomerChatReply = { reply: "", silent: true };
const HISTORY_MESSAGES = 20;
const MAX_FILES = 5;
const IMAGE_MAX = 5 * 1024 * 1024;
const PDF_MAX = 15 * 1024 * 1024;
const AUDIO_MAX = 16 * 1024 * 1024;
/** Only photos/PDFs go to the model and to the tools (a voice note is for the team to play). */
const NOT_AUDIO: Prisma.DocumentWhereInput = { NOT: { contentType: { startsWith: "audio/" } } };

const UNKNOWN_REPLY =
  "Oi! Sou o Livrinho, assistente da Pista Livre. Não achei um cadastro com este número, então já chamei alguém da equipe para te atender por aqui. É só aguardar um pouquinho.";
const MANY_REPLY =
  "Oi! Sou o Livrinho, assistente da Pista Livre. Este número está em mais de um cadastro, então chamei alguém da equipe para te atender por aqui. É só aguardar um pouquinho.";
const TEAM_REPLY =
  "Pronto, chamei alguém da equipe. A pessoa continua com você por aqui assim que puder. Enquanto isso, se quiser, eu sigo ajudando com o que estiver ao meu alcance.";
/** Asked again while the team was already called. */
const ALREADY_CALLED_REPLY =
  "Já avisei a equipe, e alguém continua com você por aqui assim que puder. Enquanto isso, se quiser, eu sigo ajudando com o que estiver ao meu alcance.";
const FAILED_REPLY = "Não consegui responder agora. Tente de novo em instantes.";

/** The customer behind this phone: one exact match, or why not. */
export async function customerByPhone(phone: string): Promise<{ id: string; name: string } | "none" | "many"> {
  // Straight from the database, by the canonical key (+55 and the 9th digit already settled).
  const key = canonicalPhone(phone);
  const matches = key
    ? await prisma.customer.findMany({ where: { phoneKey: key }, select: { id: true, name: true, isTest: true } })
    : [];
  if (matches.length === 0) return "none";
  // A test customer with the same phone as a real one doesn't make it ambiguous.
  const real = matches.filter(isRealCustomer);
  const pick = real.length > 0 ? real : matches;
  return pick.length === 1 ? { id: pick[0].id, name: pick[0].name } : "many";
}

/** The partner with this WhatsApp number (they get payout notices from the bot). */
export async function partnerByPhone(phone: string): Promise<{ id: string; name: string } | null> {
  const key = canonicalPhone(phone);
  if (!key) return null;
  const partners = await prisma.partner.findMany({ where: { phone: { not: null } }, select: { id: true, name: true, phone: true } });
  const match = partners.find((p) => canonicalPhone(p.phone) === key);
  return match ? { id: match.id, name: match.name } : null;
}

const partnerReply = (name: string) =>
  `Olá, ${name.trim().split(/\s+/)[0]}! Já chamei alguém da equipe para falar com você por aqui. É só aguardar um pouquinho.`;

/** How long after a conversation ends a thanks still belongs to it. */
const THANKS_AFTER_CLOSE_MS = 24 * 60 * 60_000;

/**
 * A plain thanks/goodbye with nothing open, within a day of the last conversation
 * of this chat closing: kept on that conversation with a short goodbye. Not a new
 * protocol, never the team (a partner thanking for the payout got "não achei um
 * cadastro" and the team was called).
 */
async function thanksAfterClosed(input: CustomerChatInput): Promise<CustomerChatReply | null> {
  if (input.files.length || input.audio) return null;
  if (!closesConversation(input.text, { afterAnythingElse: false, botAsked: false })) return null;
  const phone = input.phone.replace(/\D/g, "");
  const open = await prisma.supportTicket.findFirst({
    where: { OR: [{ chatId: input.chatId }, { phone }], status: { not: "CLOSED" } },
    select: { id: true },
  });
  if (open) return null;
  const last = await prisma.supportTicket.findFirst({
    where: {
      OR: [{ chatId: input.chatId }, { phone }],
      status: "CLOSED",
      closedAt: { gte: new Date(Date.now() - THANKS_AFTER_CLOSE_MS) },
    },
    orderBy: { closedAt: "desc" },
    select: { id: true },
  });
  if (!last) return null;
  if (await messageByExternalId(last.id, input.messageId)) return SILENT;
  await addMessage(last.id, { author: "CUSTOMER", text: input.text.trim(), externalId: input.messageId });
  return answer(last.id, "Por nada! Qualquer coisa, é só chamar por aqui.");
}

/** WhatsApp photos/PDFs → documents of the ticket (checked by their bytes). */
async function saveFiles(ticketId: string, customerId: string | null, files: CustomerChatInput["files"]) {
  const ids: string[] = [];
  const skipped: string[] = [];
  // The bridge sends the chat's recent photos again with the next text: the
  // name (author + time + kind) is stable, so one already kept is not kept twice.
  const known = new Set(
    (
      await prisma.document.findMany({
        where: { ownerType: "SUPPORT_TICKET", ownerId: ticketId },
        select: { filename: true },
      })
    ).map((d) => d.filename),
  );
  for (const f of files.slice(0, MAX_FILES)) {
    if (typeof f?.base64 !== "string" || !f.base64) continue;
    const name = (typeof f.name === "string" && f.name.trim() ? f.name.trim() : "anexo do WhatsApp").slice(0, 120);
    const body = Buffer.from(f.base64, "base64");
    const type = sniffAttachmentType(body);
    if (!type || type === "heic") {
      skipped.push(type === "heic" ? `${name}: foto em HEIC (mande em JPG)` : `${name}: só leio fotos (JPG, PNG) e PDF`);
      continue;
    }
    if (body.byteLength > (type === "application/pdf" ? PDF_MAX : IMAGE_MAX) || body.byteLength === 0) {
      skipped.push(`${name}: arquivo grande demais`);
      continue;
    }
    const ext = type === "application/pdf" ? "pdf" : type.split("/")[1];
    const base = name.replace(/\.[^./\\]+$/, "").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 80) || "anexo";
    if (known.has(`${base}.${ext}`)) continue;
    known.add(`${base}.${ext}`);
    const doc = await container.documents.attach({
      ownerType: "SUPPORT_TICKET",
      ownerId: ticketId,
      categoryId: null,
      filename: `${base}.${ext}`,
      contentType: type,
      body,
      uploadedByCustomerId: customerId,
    });
    ids.push(doc.id);
  }
  return { ids, skipped };
}

/**
 * The voice note itself, kept on the ticket so the team can PLAY it on the
 * screen (the transcription is the message's text; when it failed, this is
 * the only way to know what was said). Stored as MP3 by the document service.
 * Named by the WhatsApp message id, so a retry of the bridge keeps one copy.
 */
async function saveAudio(
  ticketId: string,
  customerId: string | null,
  audio: CustomerChatInput["audio"],
  messageId: string | null,
): Promise<string | null> {
  if (!audio || typeof audio.base64 !== "string" || !audio.base64) return null;
  const body = Buffer.from(audio.base64, "base64");
  if (body.byteLength === 0 || body.byteLength > AUDIO_MAX) return null;
  const mime = typeof audio.mimeType === "string" && audio.mimeType.startsWith("audio/") ? audio.mimeType.split(";")[0].trim() : "audio/ogg";
  const ext = ({ "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/wav": "wav", "audio/webm": "webm" } as Record<string, string>)[mime] ?? "ogg";
  const tag = (messageId ?? String(Date.now())).replace(/[^A-Za-z0-9]/g, "").slice(-12) || "audio";
  const base = `audio-${tag}`;
  const existing = await prisma.document.findFirst({
    where: { ownerType: "SUPPORT_TICKET", ownerId: ticketId, filename: { startsWith: base } },
    select: { id: true },
  });
  if (existing) return existing.id;
  try {
    const doc = await container.documents.attach({
      ownerType: "SUPPORT_TICKET",
      ownerId: ticketId,
      categoryId: null,
      filename: `${base}.${ext}`,
      contentType: mime,
      body,
      uploadedByCustomerId: customerId,
    });
    return doc.id;
  } catch (error) {
    console.warn("[support] áudio do cliente não foi guardado:", (error as Error).message);
    return null;
  }
}

type Pending = { tool: string; summary: string; payload: unknown; createdAt: string };
const PENDING_TTL_MS = 30 * 60 * 1000;

function readPending(ticket: Ticket): Pending | null {
  const p = ticket.pendingAction as Pending | null;
  if (!p || typeof p.tool !== "string") return null;
  if (Date.now() - new Date(p.createdAt).getTime() > PENDING_TTL_MS) return null;
  return p;
}

async function setPending(ticketId: string, pending: Pending | null) {
  await prisma.supportTicket.update({
    where: { id: ticketId },
    data: { pendingAction: pending ? (pending as unknown as Prisma.InputJsonValue) : (null as unknown as Prisma.InputJsonValue) },
  });
}

/** The bot's answer: stored on the ticket, then sent by the bridge. */
async function answer(ticketId: string, text: string): Promise<CustomerChatReply> {
  await addMessage(ticketId, { author: "BOT", text });
  return { reply: text };
}

/**
 * Entry point: a customer (or a stranger) wrote privately to the bot.
 * Called by /ai/chat after the bridge's signature was checked and the phone
 * turned out not to be someone of the team.
 */
export async function handleCustomerChat(input: CustomerChatInput): Promise<CustomerChatReply> {
  // "Obrigado" to a conversation that just ended (the payout notice, a closed
  // atendimento): answered on that same conversation — no new protocol, never the team.
  const afterClosed = await thanksAfterClosed(input);
  if (afterClosed) return afterClosed;

  const who = await customerByPhone(input.phone);
  const customer = typeof who === "object" ? who : null;
  const { ticket, isNew } = await openOrContinue({
    clientId: input.clientId,
    chatId: input.chatId,
    phone: input.phone.replace(/\D/g, ""),
    contactName: input.contactName,
    customerId: customer?.id ?? null,
    openedBy: "CUSTOMER",
  });
  // The bridge retried the same message: answered already (or being answered).
  if (await messageByExternalId(ticket.id, input.messageId)) return SILENT;

  // What the customer is answering (read before their message is stored).
  const previousBot = isNew ? null : await lastBotText(ticket.id);
  const files = await saveFiles(ticket.id, customer?.id ?? null, input.files);
  const audioId = await saveAudio(ticket.id, customer?.id ?? null, input.audio, input.messageId);
  const text = input.text.trim() || (files.ids.length ? "[mandou anexo]" : audioId ? "[mandou áudio]" : "");
  await addMessage(ticket.id, {
    author: "CUSTOMER",
    text: text || "[mensagem sem texto]",
    externalId: input.messageId,
    attachmentIds: audioId ? [...files.ids, audioId] : files.ids,
  });

  // Someone of the team has it: the bot stays quiet, the screen shows the message.
  if (ticket.status === "HUMAN") return SILENT;

  // A thanks to the bot's notice from someone who isn't a customer (a partner told of a payout): goodbye, not the team.
  if (
    !customer &&
    ticket.status === "BOT" &&
    previousBot &&
    files.ids.length === 0 &&
    !audioId &&
    closesConversation(text, { afterAnythingElse: asksAnythingElse(previousBot), botAsked: botAwaitsAnswer(previousBot) })
  ) {
    const reply = await answer(ticket.id, farewellText(new Date()));
    await closeTicket(ticket.id, { reason: "BOT_DONE", userId: null, note: null, notify: false });
    return reply;
  }

  if (!customer) {
    // A stranger (or a number in two registrations): the team, once; quiet afterwards.
    if (ticket.status === "WAITING_TEAM" && !isNew) return SILENT;
    // A partner is not a stranger: the team, by name, without "não achei um cadastro".
    const partner = who === "none" ? await partnerByPhone(input.phone) : null;
    if (partner) {
      await escalate(ticket.id, `Parceiro ${partner.name} escreveu`);
      return answer(ticket.id, partnerReply(partner.name));
    }
    await escalate(ticket.id, who === "many" ? "Número ligado a mais de um cadastro" : "Número sem cadastro");
    return answer(ticket.id, who === "many" ? MANY_REPLY : UNKNOWN_REPLY);
  }

  // A burst (or someone hammering the bot): store, don't spend the AI.
  if (!hitRateLimit(`support:${input.phone}`, { limit: 20, windowMs: 10 * 60_000 }).allowed) return SILENT;

  const firstName = customer.name.trim().split(/\s+/)[0] ?? "";
  const pending = readPending(ticket);

  // A "sim"/"não" to the request put together: decided here, never by the model.
  if (pending && files.ids.length === 0) {
    const decision = yesNo(text);
    if (decision === "no") {
      await setPending(ticket.id, null);
      await prisma.supportTicketEvent.create({ data: { ticketId: ticket.id, type: "CANCELLED", data: { tool: pending.tool } } });
      return answer(ticket.id, "Tudo bem, não enviei nada. Se quiser mudar algo, é só me dizer.");
    }
    if (decision === "yes") return executePending(ticket, customer.id, pending);
  }

  // "obrigado", "só isso", or "não" to the "mais alguma coisa?": the Livrinho
  // says goodbye and closes (the next message opens a new protocol).
  if (
    !pending &&
    ticket.status === "BOT" &&
    previousBot &&
    files.ids.length === 0 &&
    !audioId &&
    closesConversation(text, { afterAnythingElse: asksAnythingElse(previousBot), botAsked: botAwaitsAnswer(previousBot) })
  ) {
    const reply = await answer(ticket.id, farewellText(new Date()));
    await closeTicket(ticket.id, { reason: "BOT_DONE", userId: null, note: null, notify: false });
    return reply;
  }

  // Pure greeting → the menu (the request itself goes straight to the AI).
  if (!pending && files.ids.length === 0 && isGreeting(text)) return answer(ticket.id, menuText(firstName, await hasRefunds(customer.id)));

  // "3" after the menu = that option, said in words.
  const choice = !pending && menuChoice(text) ? menuChoice(text, await hasRefunds(customer.id)) : null;
  // Option 6, or a person asked for in any words ("quero falar com um humano"):
  // the same thing, decided here — never left to the AI.
  const byMenu = choice === MENU_OPTIONS[MENU_OPTIONS.length - 1];
  if (byMenu || (files.ids.length === 0 && asksForTeam(text))) {
    if (ticket.status === "WAITING_TEAM") return answer(ticket.id, ALREADY_CALLED_REPLY);
    await escalate(ticket.id, byMenu ? "Pediu pelo menu para falar com a equipe" : `Pediu para falar com a equipe: "${text.slice(0, 200)}"`);
    return answer(ticket.id, TEAM_REPLY);
  }
  return runCustomerAgent(ticket, customer, choice ?? text, files);
}

/**
 * false = every open rental of his is without refunds ("cliente cuida do
 * óleo"): the menu and the AI don't offer it (28/12/2026).
 */
async function hasRefunds(customerId: string): Promise<boolean> {
  const open = (await container.rentals.listByCustomer(customerId)).filter((r) => !isRentalClosed(r.status));
  return open.length === 0 || open.some(allowsReimbursement);
}

async function executePending(ticket: Ticket, customerId: string, pending: Pending): Promise<CustomerChatReply> {
  const tool = CUSTOMER_TOOLS.find((t) => t.name === pending.tool);
  await setPending(ticket.id, null);
  if (!tool || tool.kind !== "write") return answer(ticket.id, "Esse pedido expirou. Me diga de novo o que precisa.");
  const ctx = await toolContext(ticket, customerId);
  try {
    const done = await tool.execute(pending.payload, ctx);
    await prisma.supportTicketEvent.create({ data: { ticketId: ticket.id, type: "CONFIRMED", data: { tool: tool.name } } });
    await addTopic(ticket.id, tool.topic);
    return answer(ticket.id, `${done}\n\n${ANYTHING_ELSE}`);
  } catch (error) {
    const message = isDomainError(error) ? error.message : "Não consegui enviar agora.";
    await prisma.supportTicketEvent.create({
      data: { ticketId: ticket.id, type: "TOOL", data: { tool: tool.name, ok: false, error: message } },
    });
    return answer(ticket.id, `${message} Se preferir, digite "equipe" que eu chamo alguém.`);
  }
}

async function toolContext(ticket: Ticket, customerId: string): Promise<CustomerToolContext> {
  const docs = await prisma.document.findMany({
    where: { ownerType: "SUPPORT_TICKET", ownerId: ticket.id, ...NOT_AUDIO },
    select: { id: true },
  });
  return { customerId, ticketId: ticket.id, fileIds: new Set(docs.map((d) => d.id)) };
}

function customerPrompt(): string {
  return [
    "Você é o Livrinho, assistente da Pista Livre (no WhatsApp aparece como \"Livrinho Assistente\"), uma locadora de veículos, atendendo um CLIENTE no WhatsApp, em português do Brasil. Se apresente assim quando fizer sentido (\"Sou o Livrinho, assistente da Pista Livre\"), nunca como estagiário; tom profissional, cordial, simples e direto, como um bom atendente.",
    "Você só fala com ESTE cliente sobre a conta DELE: locações, cobranças e link para pagar, extrato do aluguel, reembolsos, pedidos de manutenção, troca de óleo (quando é por conta dele), notas fiscais e chaves pix. As ferramentas já estão presas ao cadastro dele: nunca fale de outra pessoa, nunca invente dado, valor, data ou link.",
    "Se o cliente já disse o que quer e você tem ferramenta para isso, faça direto. Se o pedido for vago, pergunte o que falta em UMA frase.",
    "VALORES: vêm prontos das ferramentas; repasse, nunca some nem calcule. \"Quanto devo\" / \"estou atrasado\" = meu_extrato (não some cobranças). Pagar = minhas_cobrancas e link_para_pagar da cobrança certa (mande o link inteiro). O sistema nunca manda nem recebe dinheiro por você: pagamento é pelo link; reembolso a equipe paga por fora depois de aprovar.",
    "PEDIDOS (reembolso, manutenção, troca de óleo, chave pix): junte os dados conversando. Reembolso e manutenção EXIGEM o km do painel e a FOTO DO PAINEL (hodômetro) mandada aqui; peça se faltar. Reembolso TAMBÉM EXIGE a nota fiscal ou recibo e o comprovante de pagamento : peça tudo o que falta numa mensagem só. Na TROCA DE ÓLEO nada é obrigatório: peça o km e a foto do painel uma vez; se ele não mandar, registre assim mesmo. Os anexos da conversa vêm listados com anexo_id: use a foto em que se vê o painel como foto_painel_anexo_id e olhe os outros para saber qual é a nota ou recibo e qual é o comprovante de pagamento. Quando tiver tudo, chame a ferramenta: ela NÃO grava, só monta o resumo; termine dizendo para ele responder \"sim\" para enviar ou dizer o que mudar. Nunca diga que já foi enviado antes do sim.",
    "Troca de óleo: se a locação é com óleo por conta do cliente, registrar_troca_de_oleo; senão, é pedido de manutenção preventiva para a equipe.",
    "EQUIPE: chame falar_com_a_equipe quando o cliente pedir uma pessoa, quando o assunto não estiver nas suas ferramentas (negociar dívida, contestar valor, devolução do veículo, acidente, multa de trânsito, contrato, documento, outro assunto da locadora), quando ele estiver insatisfeito ou quando você não conseguir resolver. Depois de chamar, diga que alguém da equipe continua por aqui.",
    "Pedir uma pessoa, de QUALQUER jeito (humano, atendente, alguém da equipe, gerente, \"não quero falar com robô\"), é falar_com_a_equipe. NUNCA diga que não pode passar para uma pessoa nem que não fala com outras pessoas.",
    "FORA DO ESCOPO (assuntos que não são da locadora): diga em uma frase que só ajuda com a conta dele na Pista Livre. Pedir a equipe nunca é fora do escopo.",
    `MENU: nunca escreva você mesmo a lista do que pode fazer. Quando for mostrar as opções, ponha ${MENU_MARKER} sozinho numa linha: o sistema troca pelo menu numerado (o cliente responde com o número).`,
    `FECHAMENTO: quando resolver o que ele pediu (mandou o link, mostrou o extrato, respondeu a dúvida), termine perguntando "${ANYTHING_ELSE}". Se ele responder que não, agradecer ou se despedir de qualquer jeito (obg, vlw, 👍…) sem pedir mais nada, despeça-se em uma frase e chame encerrar_atendimento.`,
    "Diga \"veículo\", nunca \"moto\" (a não ser que o cliente fale assim).",
    "FORMATAÇÃO: mensagem curta de WhatsApp; no máximo *negrito* e listas com \"- \". Sem títulos, tabelas ou blocos de código. Datas em dd/mm/aaaa.",
  ].join("\n");
}

function todayLabel(): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date());
}

async function runCustomerAgent(
  ticket: Ticket,
  customer: { id: string; name: string },
  message: string,
  files: { ids: string[]; skipped: string[] },
): Promise<CustomerChatReply> {
  const config = await container.resolveAiConfig();
  if (!config) {
    await escalate(ticket.id, "Livrinho sem IA configurada");
    return answer(ticket.id, TEAM_REPLY);
  }
  const ctx = await toolContext(ticket, customer.id);
  const fresh = await prisma.supportTicket.findUniqueOrThrow({ where: { id: ticket.id } });
  const pending = readPending(fresh);
  const refunds = await hasRefunds(customer.id);

  // History = this ticket's messages (the newest, minus the one being answered).
  const rows = await prisma.supportMessage.findMany({
    where: { ticketId: ticket.id, author: { in: ["CUSTOMER", "BOT", "STAFF"] } },
    orderBy: { createdAt: "desc" },
    take: HISTORY_MESSAGES + 1,
  });
  const earlier = rows.slice(1).reverse();
  const staffNames = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: [...new Set(earlier.map((m) => m.userId).filter((id): id is string => !!id))] } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  const history: AgentHistoryItem[] = earlier.map((m) => ({
    role: m.author === "CUSTOMER" ? "user" : "assistant",
    text:
      m.author === "STAFF"
        ? `[${staffNames.get(m.userId ?? "") ?? "Equipe"}, da equipe, escreveu:] ${m.text}`
        : m.attachmentIds.length
          ? `${m.text}\n[anexos: ${m.attachmentIds.join(", ")}]`
          : m.text,
    attachments: [],
  }));
  // The model SEES this message's files and the newest earlier ones of the ticket.
  const allFiles = await prisma.document.findMany({
    where: { ownerType: "SUPPORT_TICKET", ownerId: ticket.id, ...NOT_AUDIO },
    orderBy: { createdAt: "desc" },
    take: 6,
    select: { id: true, filename: true, createdAt: true },
  });
  const attachments = await loadAiAttachments(allFiles.map((f) => f.id)).catch(() => []);

  const context = [
    `Hoje é ${todayLabel()} (horário de Brasília).`,
    `Cliente: ${customer.name}.`,
    refunds
      ? ""
      : "Este cliente cuida do próprio óleo e NÃO tem reembolso liberado: não ofereça nem cite reembolso. Troca de óleo = registrar_troca_de_oleo. Se ELE pedir reembolso, diga que vai chamar a equipe e chame falar_com_a_equipe.",
    fresh.status === "WAITING_TEAM" ? "A equipe JÁ foi chamada neste atendimento e ainda não assumiu: não chame de novo; se ele perguntar, diga que já avisou e que alguém responde por aqui." : "",
    allFiles.length
      ? `ANEXOS DESTA CONVERSA (vão junto para você ver; o mais novo primeiro):\n${allFiles.map((f) => `• anexo_id ${f.id}: "${f.filename}"`).join("\n")}`
      : "",
    files.skipped.length ? `Arquivos que não deu para ler (diga ao cliente): ${files.skipped.join("; ")}.` : "",
    pending
      ? `PEDIDO MONTADO esperando o "sim" do cliente:\n${pending.summary}\nSe ele quiser mudar algo, chame a ferramenta de novo com o dado novo (o resumo novo substitui este). Se só confirmar, o sistema envia sozinho.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const state: { pending: Pending | null; escalated: boolean; closing: boolean } = { pending: null, escalated: false, closing: false };
  try {
    const result = await runAgent(config, {
      system: customerPrompt(),
      systemContext: context,
      history,
      message,
      attachments,
      tools: [
        ...CUSTOMER_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
        ASK_TEAM_TOOL,
        CLOSE_TOOL,
      ],
      maxSteps: 8,
      execute: async (name, rawInput) => {
        if (name === ASK_TEAM_TOOL.name) {
          const motivo = String((rawInput as { motivo?: unknown })?.motivo ?? "Pediu para falar com a equipe").slice(0, 300);
          await escalate(ticket.id, motivo);
          state.escalated = true;
          return { ok: true, content: JSON.stringify({ equipe_chamada: true }) };
        }
        if (name === CLOSE_TOOL.name) {
          state.closing = true;
          return { ok: true, content: JSON.stringify({ encerra_depois_da_sua_despedida: true }) };
        }
        const tool = CUSTOMER_TOOLS.find((t) => t.name === name);
        if (!tool) return { ok: false, content: "Ferramenta desconhecida." };
        try {
          if (tool.kind === "read") {
            const out = await tool.run(rawInput, ctx);
            await addTopic(ticket.id, tool.topic);
            await prisma.supportTicketEvent.create({ data: { ticketId: ticket.id, type: "TOOL", data: { tool: name, ok: true } } });
            return { ok: true, content: JSON.stringify(out) };
          }
          const proposal = await tool.prepare(rawInput, ctx);
          state.pending = { tool: name, summary: proposal.summary, payload: proposal.payload, createdAt: new Date().toISOString() };
          await prisma.supportTicketEvent.create({
            data: { ticketId: ticket.id, type: "REQUESTED", data: { tool: name, summary: proposal.summary } },
          });
          return {
            ok: true,
            content: JSON.stringify({
              montado: true,
              nada_foi_enviado_ainda: true,
              resumo_para_o_cliente: proposal.summary,
              proximo_passo: "Mostre o resumo e peça para responder \"sim\" para enviar.",
            }),
          };
        } catch (error) {
          const msg = isDomainError(error) ? error.message : "Não consegui consultar agora.";
          await prisma.supportTicketEvent.create({ data: { ticketId: ticket.id, type: "TOOL", data: { tool: name, ok: false, error: msg } } });
          return { ok: false, content: msg };
        }
      },
      onUsage: (usage) =>
        container.aiUsage.record({
          trace: { userId: `customer:${customer.id}`, origin: { type: "SUPPORT_TICKET", id: ticket.id } },
          sessionType: "support_chat",
          provider: config.provider,
          usage,
        }),
    });
    if (state.pending) await setPending(ticket.id, state.pending);
    const reply = withNumberedMenu(result.reply.trim(), refunds) || (state.escalated ? TEAM_REPLY : FAILED_REPLY);
    // The team may have taken it while the AI thought: then the bot doesn't talk over them.
    const now = await prisma.supportTicket.findUnique({ where: { id: ticket.id }, select: { status: true } });
    if (now?.status === "HUMAN" || now?.status === "CLOSED") return SILENT;
    const sent = await answer(ticket.id, reply);
    // The customer said goodbye in their own words ("obgd", "tmj", 👍): the AI understood, the ticket closes.
    if (state.closing && !state.pending && !state.escalated) {
      await closeTicket(ticket.id, { reason: "BOT_DONE", userId: null, note: null, notify: false });
    }
    return sent;
  } catch (error) {
    console.warn("[support] estagiário falhou:", (error as Error).message);
    return answer(ticket.id, FAILED_REPLY);
  }
}
