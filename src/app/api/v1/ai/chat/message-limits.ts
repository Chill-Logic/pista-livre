/**
 * How much text the chat takes. A whole contract pasted as text runs 30–60k
 * characters; the old 4,000 cut it silently and the model answered about half
 * a contract. Now a message takes as much as a Word file (same ceiling), and
 * whatever is cut says so, so the model tells the person instead of guessing.
 */
export const MAX_MESSAGE_CHARS = 150_000;
/** The whole history sent back each turn (newest first keep their full text). */
export const HISTORY_BUDGET_CHARS = 200_000;
/** An older message past the budget keeps its beginning. */
export const OLD_MESSAGE_CHARS = 4_000;

export function clipText(text: string, max: number, note: string): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n[… ${note}: ${(text.length - max).toLocaleString("pt-BR")} caracteres não couberam]`;
}

/** The person's message: up to MAX_MESSAGE_CHARS, with a note when cut. */
export function clipMessage(text: string): string {
  return clipText(text, MAX_MESSAGE_CHARS, "mensagem cortada");
}

/**
 * The history, newest first: each message keeps its full text (up to
 * MAX_MESSAGE_CHARS) while the budget lasts; older ones keep only their
 * beginning, marked, so a contract pasted three turns ago doesn't ride along
 * at full size forever — and the model knows to ask for it again.
 */
export function clipHistory<T extends { text: string }>(items: T[]): T[] {
  let left = HISTORY_BUDGET_CHARS;
  const out: T[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const full = clipText(item.text, MAX_MESSAGE_CHARS, "mensagem cortada");
    if (full.length <= left) {
      left -= full.length;
      out.push({ ...item, text: full });
    } else {
      const short = clipText(item.text, OLD_MESSAGE_CHARS, "mensagem antiga resumida no histórico (peça para colar de novo se precisar do resto)");
      left = Math.max(0, left - short.length);
      out.push({ ...item, text: short });
    }
  }
  return out.reverse();
}
