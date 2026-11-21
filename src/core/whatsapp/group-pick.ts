/** A group the bot listens to, as the bridge lists it for someone in it. */
export interface PickableGroup {
  id: string;
  subject: string;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();

/**
 * Which of the person's groups to read: by id, or by a piece of the name
 * ("movimentações", "livreto"), accents and emoji ignored. No name = all of
 * them (usually one or two). A name that matches none = none (the tool says
 * which ones exist).
 */
export function pickGroups<T extends PickableGroup>(groups: T[], wanted?: string): T[] {
  const w = wanted?.trim();
  if (!w) return groups;
  const byId = groups.filter((g) => g.id === w);
  if (byId.length) return byId;
  const key = fold(w);
  return key ? groups.filter((g) => fold(g.subject).includes(key)) : groups;
}
