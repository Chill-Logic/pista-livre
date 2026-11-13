/**
 * Text plumbing shared by the indexer and the query, so both sides fold the
 * same way: lower case, no accents, only letters/digits/spaces ("Manutenção"
 * and "manutencao" are the same word). Pure.
 */
export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9@.\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The words of a query worth searching (folded, at most 8, no 1-letter noise). */
export function queryTokens(query: string): string[] {
  const words = foldText(query)
    .split(/[\s.\-]+/)
    .map((w) => w.replace(/[^a-z0-9@]/g, ""))
    .filter((w) => w.length >= 2 || /\d/.test(w));
  return [...new Set(words)].slice(0, 8);
}

/**
 * A short piece of `body` around the first word that matched (with "…" when
 * cut), so a 3-page PDF shows the line that answered the search. Null when
 * no word is in the body (the title already says why it matched).
 */
export function snippetOf(body: string | null, tokens: string[], radius = 70): string | null {
  if (!body || tokens.length === 0) return null;
  const folded = body.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // NFD + strip keeps one char per char for Latin text, so positions line up.
  const sameLength = folded.length === body.length;
  let at = -1;
  for (const token of tokens) {
    const i = folded.indexOf(token);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0 || !sameLength) return null;
  const start = Math.max(0, at - radius);
  const end = Math.min(body.length, at + radius);
  const piece = body.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${piece}${end < body.length ? "…" : ""}`;
}

/** Digits of a phone with and without the country code, for exact search. */
export function phoneKeywords(phone: string | null | undefined): string[] {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return [];
  const local = digits.length >= 12 && digits.startsWith("55") ? digits.slice(2) : digits;
  return [...new Set([digits, local])];
}

/** A plate as typed in any way: "TUJ4I72", "tuj-4i72". */
export function plateKeywords(plate: string | null | undefined): string[] {
  const p = (plate ?? "").replace(/[^0-9A-Za-z]/g, "").toLowerCase();
  if (!p) return [];
  return [p, `${p.slice(0, 3)}-${p.slice(3)}`];
}
