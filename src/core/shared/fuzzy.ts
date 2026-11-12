/**
 * "Did you mean…?" for names people say the way they hear them ("Will",
 * "wiliam", "ilamis" → "Willamys"). Pure: compares by a rough Portuguese
 * sound (accents off, y→i, w→u, double letters once, silent h…) and by
 * spelling distance, word by word.
 */

/** A rough sound of the text, for comparing (not for showing). */
export function soundOf(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/ph/g, "f")
    .replace(/th/g, "t")
    .replace(/qu/g, "c")
    .replace(/k/g, "c")
    .replace(/w/g, "u")
    .replace(/y/g, "i")
    .replace(/z/g, "s")
    .replace(/(?<![cln])h/g, "")
    .replace(/(.)\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

/** 0–1: how close one said word is to one word of the record. */
function wordScore(said: string, word: string): number {
  if (!said || !word) return 0;
  if (said === word) return 1;
  // "Will" for "Willamys": the start of the word, when it says enough.
  if (said.length >= 3 && word.startsWith(said)) return 0.9;
  return 1 - distance(said, word) / Math.max(said.length, word.length);
}

/** 0–1: how close what was said is to a record's text (each said word to its best match). */
export function similarity(said: string, text: string): number {
  const query = soundOf(said).split(" ").filter(Boolean);
  const words = soundOf(text).split(" ").filter(Boolean);
  if (query.length === 0 || words.length === 0) return 0;
  const total = query.reduce((sum, q) => sum + Math.max(...words.map((w) => wordScore(q, w))), 0);
  return total / query.length;
}

/** The records closest to what was said (best first), above `min`. */
export function closest<T>(said: string, items: T[], textOf: (item: T) => string, { min = 0.55, max = 5 } = {}): T[] {
  return items
    .map((item) => ({ item, score: similarity(said, textOf(item)) }))
    .filter((x) => x.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.item);
}
