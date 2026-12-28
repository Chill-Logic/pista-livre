/**
 * Atendimento do cliente no WhatsApp: as regras puras (sem banco, testadas).
 * Um atendimento = um protocolo. O estagiário atende (BOT); o cliente pode pedir
 * a equipe (WAITING_TEAM); alguém assume (HUMAN) e encerra (CLOSED). Os
 * carimbos de cada passo são o SLA.
 */

export const SUPPORT_STATUSES = ["BOT", "WAITING_TEAM", "HUMAN", "CLOSED"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

/**
 * RESOLVED = a equipe encerrou; BOT_DONE = o cliente fechou a conversa com o
 * Livrinho ("obrigado", "só isso"); BOT_IDLE = a conversa com o Livrinho parou;
 * TIMEOUT = 24 h sem ninguém.
 */
export type SupportCloseReason = "RESOLVED" | "BOT_DONE" | "BOT_IDLE" | "TIMEOUT";

/** Conversa só com o estagiário parada por 2 h: o atendimento fecha (a próxima mensagem abre outro). */
export const BOT_IDLE_MS = 2 * 60 * 60 * 1000;
/** O Livrinho resolveu e perguntou "mais alguma coisa?": sem resposta em 30 min, fecha. */
export const BOT_WRAP_UP_MS = 30 * 60 * 1000;
/** Com a equipe (pedida ou assumida) e parada por 24 h: fecha sozinho, para ninguém ficar preso. */
export const TEAM_IDLE_MS = 24 * 60 * 60 * 1000;

export const SUPPORT_STATUS_LABEL: Record<SupportStatus, string> = {
  BOT: "Livrinho atendendo",
  WAITING_TEAM: "Aguardando a equipe",
  HUMAN: "Com a equipe",
  CLOSED: "Encerrado",
};

export const SUPPORT_CLOSE_REASON_LABEL: Record<SupportCloseReason, string> = {
  RESOLVED: "Encerrado pela equipe",
  BOT_DONE: "Resolvido pelo Livrinho",
  BOT_IDLE: "Resolvido pelo Livrinho",
  TIMEOUT: "Encerrado por inatividade",
};

/** O assunto de cada ferramenta do estagiário, para o relatório ("reembolso", "cobranças"…). */
export const SUPPORT_TOPICS: Record<string, string> = {
  cobrancas: "Cobranças",
  pagamento: "Link de pagamento",
  extrato: "Extrato",
  reembolso: "Reembolso",
  manutencao: "Manutenção",
  oleo: "Troca de óleo",
  carteira: "Chave pix",
  notas: "Notas fiscais",
  locacao: "Locação",
  equipe: "Falar com a equipe",
};

/** "20261209-0007": o dia em Brasília (aaaammdd) e a sequência do dia. */
export function formatProtocol(dayKey: string, sequence: number): string {
  return `${dayKey}-${String(sequence).padStart(4, "0")}`;
}

/** "2026-12-09" → "20261209". */
export function protocolDayKey(isoDay: string): string {
  return isoDay.replace(/-/g, "");
}

/** The sequence inside a protocol ("20261209-0007" → 7); 0 when it isn't one. */
export function protocolSequence(protocol: string): number {
  const m = /^\d{8}-(\d+)$/.exec(protocol);
  return m ? Number(m[1]) : 0;
}

/**
 * Should this open ticket be closed before the new message (and a new one
 * opened)? A chat with the bot only closes after 2 h quiet — 30 min when the
 * bot already solved it and asked "mais alguma coisa?" (`wrappingUp`); one
 * with the team (asked for or assumed) after 24 h — then it's TIMEOUT, so the SLA shows it.
 */
export function staleCloseReason(
  ticket: { status: SupportStatus; lastMessageAt: Date; wrappingUp?: boolean },
  now: Date,
): SupportCloseReason | null {
  if (ticket.status === "CLOSED") return null;
  const idle = now.getTime() - ticket.lastMessageAt.getTime();
  if (ticket.status === "BOT") return idle >= (ticket.wrappingUp ? BOT_WRAP_UP_MS : BOT_IDLE_MS) ? "BOT_IDLE" : null;
  return idle >= TEAM_IDLE_MS ? "TIMEOUT" : null;
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const GREETING_WORDS = new Set([
  "oi", "oii", "oiii", "ola", "opa", "eai", "e ai", "salve", "bom dia", "boa tarde", "boa noite",
  "tudo bem", "tudo bom", "blz", "beleza", "hello", "alo", "estagiario", "oi estagiario", "livrinho", "oi livrinho", "ola livrinho",
]);

/**
 * Only a greeting ("Oi", "Bom dia!", "oi, tudo bem?"), nothing asked: the bot
 * answers with the menu, no AI. Anything else ("oi, quero pagar") goes to the AI.
 */
export function isGreeting(text: string): boolean {
  const t = fold(text);
  if (!t || t.length > 40) return false;
  if (GREETING_WORDS.has(t)) return true;
  // "oi tudo bem", "bom dia estagiario", "ola boa tarde": every piece is a greeting.
  const parts = t.split(" ");
  const pieces: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const two = `${parts[i]} ${parts[i + 1] ?? ""}`.trim();
    if (GREETING_WORDS.has(two)) {
      pieces.push(two);
      i++;
    } else if (GREETING_WORDS.has(parts[i])) {
      pieces.push(parts[i]);
    } else {
      return false;
    }
  }
  return pieces.length > 0;
}

const YES = new Set([
  "sim", "s", "pode", "pode sim", "pode enviar", "pode mandar", "confirmo", "confirmar", "isso",
  "isso mesmo", "ok", "okay", "certo", "beleza", "manda", "envia", "sim pode", "sim por favor", "claro", "correto", "ta certo", "esta certo",
]);
const NO = new Set(["nao", "n", "cancela", "cancelar", "nao quero", "deixa", "esquece", "nao pode", "nao envia", "pare"]);

/**
 * A clear "sim"/"não" to the request waiting for confirmation (short answers
 * only: "sim, mas o valor é 90" is not a yes — it goes to the AI).
 */
export function yesNo(text: string): "yes" | "no" | null {
  const t = fold(text);
  if (!t || t.length > 24) return null;
  if (YES.has(t)) return "yes";
  if (NO.has(t)) return "no";
  return null;
}

export const MENU_OPTIONS = [
  "Ver minhas cobranças e pegar o link para pagar",
  "Ver o extrato da minha locação",
  "Pedir reembolso",
  "Pedir manutenção",
  "Ver meus pedidos (reembolso e manutenção)",
  "Falar com a equipe",
] as const;

/**
 * The menu of a customer without refunds (he takes care of the oil, 28/12/2026):
 * "Pedir reembolso" gives its place to the oil change, so every other number
 * stays the same.
 */
const NO_REFUND_OPTIONS = [
  MENU_OPTIONS[0],
  MENU_OPTIONS[1],
  "Registrar troca de óleo",
  MENU_OPTIONS[3],
  "Ver meus pedidos de manutenção",
  MENU_OPTIONS[5],
] as const;

const optionsFor = (refunds: boolean): readonly string[] => (refunds ? MENU_OPTIONS : NO_REFUND_OPTIONS);
const menuLines = (refunds: boolean) => optionsFor(refunds).map((o, i) => `${i + 1}. ${o}`);
const MENU_FOOTER = "É só responder com o número ou me dizer o que precisa.";

/** The fixed menu (no AI): greeting, vague request, or "menu". */
export function menuText(firstName: string | null, refunds = true): string {
  const hello = firstName ? `Oi, ${firstName}! ` : "Oi! ";
  return [`${hello}Sou o Livrinho, assistente da Pista Livre. Posso te ajudar com:`, ...menuLines(refunds), "", MENU_FOOTER].join("\n");
}

/** Where the AI wants the options shown: the system puts the numbered menu there. */
export const MENU_MARKER = "[MENU]";

/** A list line that is one of the menu's options, in the AI's own words. */
const OPTION_HINTS = [/cobranc|pagar|boleto/, /extrato/, /reembolso/, /manutenc/, /pedidos/, /equipe|atendente|pessoa/];
const LIST_LINE = /^\s*(?:[-*•·▪◦]|\d+[.)])\s+(.+)$/;

/**
 * The menu is ALWAYS the numbered one (a bare "6" then works). `[MENU]` in
 * the AI's answer becomes the menu; a list the AI wrote with the options
 * itself (bullets, its own wording) is swapped for the numbered one.
 */
export function withNumberedMenu(reply: string, refunds = true): string {
  if (reply.includes(MENU_MARKER)) {
    const block = ["Posso te ajudar com:", ...menuLines(refunds), "", MENU_FOOTER].join("\n");
    return reply
      .replace(/\n*\s*\[MENU\]\s*\n*/, `\n\n${block}\n\n`)
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  const lines = reply.split("\n");
  for (let start = 0; start < lines.length; start++) {
    if (!LIST_LINE.test(lines[start])) continue;
    let end = start;
    while (end + 1 < lines.length && LIST_LINE.test(lines[end + 1])) end++;
    const items = lines.slice(start, end + 1).map((l) => fold(LIST_LINE.exec(l)?.[1] ?? ""));
    const hits = OPTION_HINTS.filter((hint) => items.some((item) => hint.test(item))).length;
    // The customer's own items (a charge, a request) carry values and dates: never the menu.
    const plain = items.every((item) => !/\d/.test(item) && item.length <= 80);
    if (hits >= 4 && plain) {
      lines.splice(start, end - start + 1, ...menuLines(refunds));
      return lines.join("\n");
    }
    start = end;
  }
  return reply;
}

const TEAM_WHO =
  "(humano|humana|atendente|equipe|gerente|responsavel|operador|operadora|funcionario|funcionaria|suporte|dono|alguem da equipe|alguem de verdade|alguem real|pessoa de verdade|pessoa real|gente de verdade|uma pessoa|outra pessoa|alguem)";
const TEAM_ASK_PATTERNS = [
  // "equipe", "atendente", "humano" — alone
  /^(equipe|atendente|atendimento|humano|pessoa|suporte|atendimento humano|falar com a equipe)$/,
  // "quero falar com um humano", "posso conversar com alguém da equipe?"
  new RegExp(`\\b(falar|fala|falo|conversar|converso|papo) com (o |a |um |uma |algum |alguma )?${TEAM_WHO}\\b`),
  // "me passa pra um atendente", "chama alguém da equipe", "quero um humano"
  new RegExp(
    `\\b(chama|chamar|chame|passa|passar|transfere|transferir|encaminha|encaminhar|quero|queria|gostaria de|preciso de|cade|tem) (me )?(pra |para |com )?(o |a |um |uma |algum |alguma )?(humano|humana|atendente|equipe|gerente|responsavel|operador|operadora|alguem da equipe|alguem de verdade|pessoa de verdade|gente de verdade)\\b`,
  ),
  /\batendimento (humano|com (uma )?pessoa)\b/,
  /\b(nao quero|chega de|cansei de|para de|nao aguento|nao gosto de) (falar com |conversar com )?(um |uma |o |a |esse |essa )?(robo|bot|maquina|ia|inteligencia artificial)\b/,
];

/**
 * The customer wants a person, said any way ("quero falar com um humano",
 * "me passa pra um atendente", "chega de robô"): the same as menu option 6,
 * decided here and never left to the AI. "Não quero falar com atendente" is not.
 */
export function asksForTeam(text: string): boolean {
  const t = fold(text);
  if (!t || t.length > 200) return false;
  if (/\bnao (quero|preciso|precisa|precisamos)( de)? (falar|conversar|chamar|um|uma|a|o)\b(?!.*\b(robo|bot|maquina)\b)/.test(t)) {
    return false;
  }
  return TEAM_ASK_PATTERNS.some((p) => p.test(t));
}

/** What the Livrinho asks when it solved something: the customer may close with a "não". */
export const ANYTHING_ELSE = "Posso ajudar em mais alguma coisa?";

/** Is this bot message the "posso ajudar em mais alguma coisa?" (its own words count too)? */
export function asksAnythingElse(botText: string): boolean {
  const lines = fold(botText).split(" ");
  const tail = lines.slice(-12).join(" ");
  return /\b(mais alguma coisa|algo mais|mais algo|outra coisa|mais alguma duvida|outra duvida)\b/.test(tail);
}

const ACK_WORDS = "ok|okay|certo|beleza|blz|show|perfeito|otimo|top|tranquilo|de boa|entendi|ta bom|ta certo|ta otimo|maravilha|tudo certo|tudo bem|combinado|fechado";
const THANK_WORDS = "obrigad[oa]|obgd[ao]?|obgdo|obg|brigadao|brigad[oa]|valeu|vlw|agradeco|grat[oa]|tmj";
const AFTER_WORDS = "muito|mesmo|demais|ai|viu|livrinho|pela ajuda|por tudo|mais uma vez|entao|por enquanto|por hoje";
/** "obrigado", "ok, valeu", "beleza obrigado pela ajuda". */
const THANKS = new RegExp(`^((${ACK_WORDS}) )*(muito )?(${THANK_WORDS})( (${THANK_WORDS}|${AFTER_WORDS}))*$`);
/** "só isso", "era só isso, obrigado", "resolvido". */
const ONLY_THAT = new RegExp(
  `^((e|era|eh|por enquanto|por hoje|entao) )*(e )?(so isso|nada mais|mais nada|e so|resolvido|ta resolvido|ja resolveu|era isso)( (${THANK_WORDS}|${AFTER_WORDS}))*$`,
);
/** Answers to "mais alguma coisa?": "não", "nada", "não, obrigado", "ok". */
const NO_MORE = new RegExp(
  `^((nao|n|nop|nada|so|nao precisa|tudo certo|${ACK_WORDS}) ?)+( (${THANK_WORDS}|${AFTER_WORDS}))*$`,
);
const EMOJI = /[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f]/gu;

/**
 * The bot's last message waits for something from the customer (a question,
 * "mande a foto", "responda sim"): then a thanks is not a goodbye.
 */
export function botAwaitsAnswer(botText: string): boolean {
  if (asksAnythingElse(botText)) return false;
  const t = botText.trim();
  return /\?\s*\S{0,3}$/.test(t) || /\b(mande|manda|envie|envia|me diga|me fala|responda|informe|confirme)\b/i.test(fold(t));
}

/**
 * The customer closes the conversation with the Livrinho: "obrigado", "valeu",
 * "só isso", "era só isso, obrigado". Right after the "mais alguma coisa?"
 * (`afterAnythingElse`) also "não", "nada", "ok", 👍. While the bot waits for
 * an answer (`botAsked`) nothing closes. "obrigado, mas e o boleto?" goes on.
 */
export function closesConversation(text: string, opts: { afterAnythingElse: boolean; botAsked: boolean }): boolean {
  const t = fold(text.replace(EMOJI, " "));
  const onlyEmoji = !t && /\p{Extended_Pictographic}/u.test(text);
  if (t.length > 60) return false;
  if (opts.afterAnythingElse) return onlyEmoji || (!!t && (NO_MORE.test(t) || THANKS.test(t) || ONLY_THAT.test(t)));
  if (opts.botAsked || !t) return false;
  return THANKS.test(t) || ONLY_THAT.test(t);
}

/** "3" (right after the menu) → the option's words, which the AI then handles. */
export function menuChoice(text: string, refunds = true): string | null {
  const m = /^\s*([1-9])\s*[.)-]?\s*$/.exec(text);
  if (!m) return null;
  return optionsFor(refunds)[Number(m[1]) - 1] ?? null;
}

/** Is this bot message the menu? (so a bare "3" after it is a choice). */
export function isMenuMessage(text: string): boolean {
  return text.includes("Posso te ajudar com:") && text.includes(`1. ${MENU_OPTIONS[0]}`);
}

export interface TicketForMetrics {
  status: SupportStatus;
  openedAt: Date;
  firstBotReplyAt: Date | null;
  escalatedAt: Date | null;
  assignedAt: Date | null;
  firstStaffReplyAt: Date | null;
  closedAt: Date | null;
  closeReason: SupportCloseReason | null;
  customerId: string | null;
  topics: string[];
  assignedUserId: string | null;
}

export interface SupportMetrics {
  total: number;
  open: number;
  waitingTeam: number;
  withTeam: number;
  /** Closed without ever needing the team. */
  resolvedByBot: number;
  /** % of the closed ones the bot solved alone (null = none closed). */
  botResolutionRate: number | null;
  escalated: number;
  withoutRegistration: number;
  /** Median minutes (null = no case in the period). */
  medianMinutes: {
    /** Pediu a equipe → alguém assumiu. */
    waitForTeam: number | null;
    /** Pediu a equipe → 1ª mensagem da equipe. */
    firstStaffReply: number | null;
    /** Aberto → encerrado. */
    resolution: number | null;
    /** 1ª mensagem → 1ª resposta do estagiário. */
    firstBotReply: number | null;
  };
  /** Pedidos à equipe que ainda esperam alguém assumir, o mais antigo (minutos). */
  oldestWaitingMinutes: number | null;
  topics: { topic: string; label: string; count: number }[];
  byAgent: { userId: string; assumed: number; medianWaitMinutes: number | null }[];
}

const minutes = (from: Date | null, to: Date | null) =>
  from && to ? Math.max(0, (to.getTime() - from.getTime()) / 60_000) : null;

/** Median, rounded to 1 decimal (null for an empty list). */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const m = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return Math.round(m * 10) / 10;
}

/** The numbers of the Atendimento screen for a set of tickets (pure). */
export function supportMetrics(tickets: TicketForMetrics[], now: Date): SupportMetrics {
  const numbers = (pick: (t: TicketForMetrics) => number | null) =>
    tickets.map(pick).filter((v): v is number => v !== null);
  const closed = tickets.filter((t) => t.status === "CLOSED");
  const resolvedByBot = closed.filter((t) => !t.escalatedAt && !t.assignedAt).length;
  const waiting = tickets.filter((t) => t.status === "WAITING_TEAM");
  const oldest = waiting.reduce<Date | null>(
    (acc, t) => (t.escalatedAt && (!acc || t.escalatedAt < acc) ? t.escalatedAt : acc),
    null,
  );
  const topicCount = new Map<string, number>();
  for (const t of tickets) for (const topic of new Set(t.topics)) topicCount.set(topic, (topicCount.get(topic) ?? 0) + 1);
  const agents = new Map<string, number[]>();
  for (const t of tickets) {
    if (!t.assignedUserId || !t.assignedAt) continue;
    const list = agents.get(t.assignedUserId) ?? [];
    const wait = minutes(t.escalatedAt, t.assignedAt);
    if (wait !== null) list.push(wait);
    agents.set(t.assignedUserId, list);
  }
  return {
    total: tickets.length,
    open: tickets.length - closed.length,
    waitingTeam: waiting.length,
    withTeam: tickets.filter((t) => t.status === "HUMAN").length,
    resolvedByBot,
    botResolutionRate: closed.length ? Math.round((resolvedByBot / closed.length) * 1000) / 10 : null,
    escalated: tickets.filter((t) => t.escalatedAt).length,
    withoutRegistration: tickets.filter((t) => !t.customerId).length,
    medianMinutes: {
      waitForTeam: median(numbers((t) => minutes(t.escalatedAt, t.assignedAt))),
      firstStaffReply: median(numbers((t) => minutes(t.escalatedAt ?? t.assignedAt, t.firstStaffReplyAt))),
      resolution: median(numbers((t) => (t.status === "CLOSED" ? minutes(t.openedAt, t.closedAt) : null))),
      firstBotReply: median(numbers((t) => minutes(t.openedAt, t.firstBotReplyAt))),
    },
    oldestWaitingMinutes: oldest ? Math.round(minutes(oldest, now)!) : null,
    topics: [...topicCount.entries()]
      .map(([topic, count]) => ({ topic, label: SUPPORT_TOPICS[topic] ?? topic, count }))
      .sort((a, b) => b.count - a.count),
    byAgent: [...agents.entries()].map(([userId, waits]) => ({
      userId,
      assumed: tickets.filter((t) => t.assignedUserId === userId).length,
      medianWaitMinutes: median(waits),
    })),
  };
}

/** "4 min", "1 h 20 min", "2 dias" — for the group notices and the screen. */
export function durationLabel(totalMinutes: number): string {
  const m = Math.round(totalMinutes);
  if (m < 1) return "menos de 1 min";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  return `${Math.floor(h / 24)} dias`;
}

/**
 * A reply from the team goes out signed, like the operators of a telecom do
 * on WhatsApp: "*Karina, disse:*" in bold, a blank line, then the text. The
 * customer knows a person took over (the Estagiário never signs).
 */
export function signedStaffText(staffName: string | null, text: string): string {
  const first = staffName?.trim().split(/\s+/)[0];
  return first ? `*${first}, disse:*\n\n${text}` : text;
}

/** Brasília has no daylight saving time since 2019: always UTC−3. */
function brasiliaHour(now: Date): number {
  return new Date(now.getTime() - 3 * 60 * 60 * 1000).getUTCHours();
}

/** The goodbye the Livrinho sends when the team closes the conversation, or when the customer does. */
export function farewellText(now: Date): string {
  const h = brasiliaHour(now);
  const wish = h >= 5 && h < 12 ? "Um ótimo dia" : h >= 12 && h < 18 ? "Uma ótima tarde" : "Uma ótima noite";
  return `Obrigado por conversar com a gente. Qualquer coisa, é só chamar por aqui. ${wish} para você! 😊`;
}

/** How long "modo cliente" lasts when nobody turns it off. */
export const CUSTOMER_MODE_MS = 2 * 60 * 60 * 1000;

/**
 * "modo cliente" / "modo equipe" in the bot's private chat: someone of the team
 * whose number is also a customer's tests the Estagiário from their own phone.
 */
export function customerModeCommand(text: string): "on" | "off" | null {
  const t = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[.!]+$/, "")
    .trim();
  if (/^modo cliente$/.test(t)) return "on";
  if (/^(modo|sair do modo) (equipe|operador|livrinho|normal)$|^sair do modo cliente$/.test(t)) return "off";
  return null;
}

/**
 * The customer's messages still without the blue ticks: the ones after the
 * last answer (bot or team) that reached them. Read receipts go only when someone of the team
 * opens the conversation; sending one again changes nothing on WhatsApp.
 * Messages without a WhatsApp id (older ones) are skipped.
 */
export function unreadCustomerMessageIds(
  messages: Array<{ author: string; externalId: string | null; delivery?: string | null }>,
  max = 50,
): string[] {
  const ids: string[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    // A team reply that didn't go out isn't an answer the customer got.
    const answered = m.author === "BOT" || (m.author === "STAFF" && m.delivery !== "FAILED");
    if (answered) break;
    if (m.author === "CUSTOMER" && m.externalId) ids.unshift(m.externalId);
  }
  return ids.slice(-max);
}

/** Who is looking at the Atendimento screen. */
export type SupportViewer = { id: string; role: string };

const isAdmin = (viewer: SupportViewer) => viewer.role === "ADMIN";

/**
 * Who sees a ticket. Once someone assumed it, it is theirs: the rest of the
 * team stops seeing it (09/12: "senão vai parecer microgerenciamento").
 * ADMIN sees every ticket (owner, 10/12) — but only reads someone else's:
 * see `canAct`. Unassigned ones (with the bot, waiting, or taken from the
 * bot's phone) are for everyone.
 */
export function visibleToWhere(viewer: SupportViewer): { OR?: Array<{ assignedUserId: string | null }> } {
  if (isAdmin(viewer)) return {};
  return { OR: [{ assignedUserId: null }, { assignedUserId: viewer.id }] };
}

export function canSee(ticket: { assignedUserId: string | null }, viewer: SupportViewer): boolean {
  return isAdmin(viewer) || !ticket.assignedUserId || ticket.assignedUserId === viewer.id;
}

/**
 * Acting on a ticket (answer, assume, give back, close, "digitando…", blue
 * ticks) stays with who holds it: nobody takes over someone else's, not even
 * an admin, who only reads it.
 */
export function canAct(ticket: { assignedUserId: string | null }, userId: string): boolean {
  return !ticket.assignedUserId || ticket.assignedUserId === userId;
}
