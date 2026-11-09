/** Case/accent-insensitive "contains" for in-memory search. */
export function matchesSearch(
  q: string | undefined,
  ...values: (string | null | undefined)[]
): boolean {
  if (!q) return true;
  const fold = (v: string) =>
    v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const needle = fold(q);
  return values.some((v) => v != null && fold(v).includes(needle));
}
