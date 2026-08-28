/**
 * Derives a URL-safe slug from a human name. Slugs are always generated from
 * the name, never entered by users. Strips diacritics, lowercases and collapses
 * any run of non-alphanumeric characters into a single hyphen.
 *
 *   "Furgão / Carga" -> "furgao-carga"
 *   "Passageiro / Minivan" -> "passageiro-minivan"
 */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "") // remove accent marks
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
