import { createHash } from "node:crypto";

/**
 * WhatsApp approvals are decided by the backend, never by the model.
 *
 * A write the bot proposed is confirmed only by the NEXT message of the same
 * person that is, once normalized, exactly one of a short list of affirmatives
 * ("sim", "ok", 👍…) or that carries the short code shown under the preview.
 * Anything else — "pronto, pode montar", a question, a correction, a message
 * of someone else — does not confirm (a real case: "pronto, pode montar"
 * recorded a maintenance in production because the model read it as a yes).
 * Pure helpers, tested without a database.
 */

/** The whole message must be one of these (after `normalizeApproval`). */
export const AFFIRMATIVE_REPLIES: ReadonlySet<string> = new Set([
  "sim",
  "s",
  "confirmo",
  "confirma",
  "pode",
  "pode sim",
  "ok",
  "isso",
  "👍",
]);

const THUMBS_UP = "👍";
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_DIGITS = "23456789";

/**
 * Lowercase, no accents, no punctuation, no emoji (a lone 👍, any skin tone,
 * stays as "👍"). The bot's name at the start ("Livrinho, sim"), @mentions and
 * the "(áudio)" mark of a transcribed voice note are dropped.
 */
export function normalizeApproval(text: string): string {
  let t = (text ?? "").trim();
  t = t.replace(/^\(\s*[áa]udio\s*\)\s*/i, "");
  // A message made only of thumbs up (skin tones, variation selectors, spaces).
  const bare = t.replace(/[\u{1F3FB}-\u{1F3FF}\u{FE0F}\s]/gu, "");
  if (bare.length > 0 && bare.split(THUMBS_UP).every((part) => part === "")) return THUMBS_UP;
  t = t
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}@\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = t.split(" ").filter(Boolean);
  while (words.length > 1 && (words[0].startsWith("@") || words[0] === "livrinho")) words.shift();
  return words.filter((w) => !w.startsWith("@")).join(" ");
}

export function isAffirmativeReply(text: string): boolean {
  return AFFIRMATIVE_REPLIES.has(normalizeApproval(text));
}

/** A word that says no: a message with it never confirms, even with the code. */
const NEGATIVE_WORDS = new Set(["nao", "n", "cancela", "cancelar", "cancele", "nunca", "espera", "pera"]);

/**
 * The short code of a pending action, shown under the preview ("KP27"): two
 * letters and two digits, derived from the action id (no column needed).
 */
export function approvalCodeOf(actionId: string): string {
  const h = createHash("sha256").update(actionId).digest();
  return (
    CODE_LETTERS[h[0] % CODE_LETTERS.length] +
    CODE_LETTERS[h[1] % CODE_LETTERS.length] +
    CODE_DIGITS[h[2] % CODE_DIGITS.length] +
    CODE_DIGITS[h[3] % CODE_DIGITS.length]
  );
}

export interface ApprovalCandidate {
  id: string;
  /** Who asked for it. */
  userId: string;
  expiresAt: Date;
}

export interface ApprovalDecision {
  /** Run these now. */
  confirm: string[];
  /**
   * The person's other pending actions: this was their next message and it did
   * not confirm them, so they are discarded (a later "sim" never reaches them).
   */
  discard: string[];
}

/**
 * What this message decides. Only the sender's own actions, still valid, are
 * candidates; someone else's message never confirms (nor discards) anything.
 * - a code shown under a preview → that action (a negative word cancels it);
 * - an exact affirmative → the action the message replies to, if it replies
 *   to one, else every candidate (the footer said "sim confirma todas");
 * - anything else → nothing is confirmed.
 */
export function decideApproval(
  message: string,
  pending: ApprovalCandidate[],
  sender: { userId: string },
  now: Date,
  repliedTo: string[] = [],
): ApprovalDecision {
  const candidates = pending.filter((p) => p.userId === sender.userId && p.expiresAt > now);
  if (candidates.length === 0) return { confirm: [], discard: [] };
  const ids = candidates.map((p) => p.id);
  const normalized = normalizeApproval(message);
  const words = new Set(normalized.split(" ").filter(Boolean));
  const negative = [...words].some((w) => NEGATIVE_WORDS.has(w));

  const codes = new Map<string, string[]>();
  for (const id of ids) {
    const code = approvalCodeOf(id).toLowerCase();
    codes.set(code, [...(codes.get(code) ?? []), id]);
  }
  // Two candidates with the same code: that code decides nothing.
  const byCode = [...words].flatMap((w) => {
    const owners = codes.get(w);
    return owners && owners.length === 1 ? owners : [];
  });

  let confirm: string[] = [];
  if (!negative && byCode.length > 0) {
    confirm = [...new Set(byCode)];
  } else if (!negative && AFFIRMATIVE_REPLIES.has(normalized)) {
    const replied = ids.filter((id) => repliedTo.includes(id));
    confirm = replied.length > 0 ? replied : ids;
  }
  return { confirm, discard: ids.filter((id) => !confirm.includes(id)) };
}

/**
 * The lines the backend appends under the bot's reply when it proposed writes
 * on WhatsApp: how to confirm, in fixed words (never the model's).
 */
export function approvalFooter(actions: { id: string; summary: string }[]): string {
  if (actions.length === 0) return "";
  if (actions.length === 1) {
    const code = approvalCodeOf(actions[0].id);
    return `Para confirmar, responda só *sim* (ou o código *${code}*). Qualquer outra resposta não grava nada.`;
  }
  return [
    "Aguardando confirmação:",
    ...actions.map((a) => `• *${approvalCodeOf(a.id)}* — ${a.summary}`),
    "Responda só *sim* para confirmar todas, ou o código de uma. Qualquer outra resposta não grava nada.",
  ].join("\n");
}

/** The fixed reply after the backend ran (or failed to run) the confirmed actions. */
export function approvalReply(results: { summary: string; ok: boolean; error?: string }[]): string {
  return results
    .map((r) => (r.ok ? `✅ Feito: ${r.summary}` : `Não consegui concluir: ${r.summary}${r.error ? ` (${r.error})` : ""}`))
    .join("\n");
}

/**
 * For the model, when this message did not confirm what was waiting: those
 * proposals were discarded by the system. If the person asked for a change,
 * propose again with it; if they refused, say nothing was recorded.
 */
export function discardedActionsContext(summaries: string[]): string {
  if (summaries.length === 0) return "";
  return [
    "PROPOSTAS DESCARTADAS PELO SISTEMA (esta mensagem não era a confirmação; nada foi gravado):",
    ...summaries.map((s) => `• ${s}`),
    "Se a pessoa pediu para mudar algo, chame de novo a ferramenta com a mudança e mostre a prévia nova. Se recusou, diga só que não gravou. Nunca diga que algo foi feito.",
  ].join("\n");
}
