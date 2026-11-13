import {
  SEARCH_ENTITY_TYPES,
  SEARCH_TYPE_LABELS,
  type SearchDetail,
  type SearchEntityType,
  type SearchHit,
} from "./search-entry";
import { snippetOf } from "./search-text";

/** One line of the palette. */
export interface SearchResultItem {
  type: SearchEntityType;
  id: string;
  title: string;
  subtitle: string | null;
  snippet: string | null;
  /** Where Enter goes (a charge opens its rental). */
  target: { type: string; id: string | null };
  details: SearchDetail[];
  occurredAt: string | null;
}

export interface SearchGroup {
  /** "shortcut" = the recognized pattern (plate, CPF…), always first. */
  key: SearchEntityType | "shortcut";
  label: string;
  items: SearchResultItem[];
  /** How many matched in all (the group shows `items`, "ver mais" asks for the rest). */
  total: number;
}

/**
 * How much each kind weighs when two results tie — the owner's order
 * (2026-11-12): locações › cobranças › clientes › veículos.
 */
const TYPE_WEIGHT: Partial<Record<SearchEntityType, number>> = {
  rental: 0.5,
  payment: 0.4,
  customer: 0.35,
  vehicle: 0.3,
};

const DAY_MS = 86_400_000;

/** Final score: database relevance + "alive" + recent + the kind's weight. */
export function scoreHit(hit: SearchHit, now: Date): number {
  let recency = 0;
  if (hit.occurredAt) {
    const days = Math.abs(now.getTime() - hit.occurredAt.getTime()) / DAY_MS;
    recency = days <= 30 ? 0.3 : days <= 90 ? 0.15 : 0;
  }
  return (
    hit.score +
    (hit.match === "pattern" ? 10 : 0) +
    hit.boost * 0.3 +
    recency +
    (TYPE_WEIGHT[hit.entityType] ?? 0)
  );
}

function toItem(hit: SearchHit, tokens: string[]): SearchResultItem {
  return {
    type: hit.entityType,
    id: hit.entityId,
    title: hit.title,
    subtitle: hit.subtitle,
    snippet: snippetOf(hit.body, tokens),
    target: { type: hit.targetType, id: hit.targetId },
    details: hit.details,
    occurredAt: hit.occurredAt ? hit.occurredAt.toISOString() : null,
  };
}

/**
 * Hits → groups. A record found by pattern AND by text appears once (in the
 * "Atalho" group); groups follow the fixed order of SEARCH_ENTITY_TYPES (the
 * eye learns where clients are); inside a group, best score first.
 */
export function groupHits(
  hits: SearchHit[],
  opts: { tokens: string[]; perGroup: number; shortcutLabel: string | null; now: Date },
): SearchGroup[] {
  const best = new Map<string, { hit: SearchHit; score: number }>();
  for (const hit of hits) {
    const key = `${hit.entityType}:${hit.entityId}`;
    const score = scoreHit(hit, opts.now);
    const seen = best.get(key);
    // A pattern hit scores +10, so it always wins over the same record by text.
    if (!seen || score > seen.score) best.set(key, { hit, score });
  }
  const ranked = [...best.values()].sort((a, b) => b.score - a.score);
  const groups: SearchGroup[] = [];

  const shortcut = ranked.filter((r) => r.hit.match === "pattern");
  if (shortcut.length > 0) {
    groups.push({
      key: "shortcut",
      label: opts.shortcutLabel ?? "Atalho",
      items: shortcut.slice(0, Math.max(opts.perGroup, 8)).map((r) => toItem(r.hit, opts.tokens)),
      total: shortcut.length,
    });
  }

  const rest = ranked.filter((r) => r.hit.match !== "pattern");
  for (const type of SEARCH_ENTITY_TYPES) {
    const ofType = rest.filter((r) => r.hit.entityType === type);
    if (ofType.length === 0) continue;
    groups.push({
      key: type,
      label: SEARCH_TYPE_LABELS[type],
      items: ofType.slice(0, opts.perGroup).map((r) => toItem(r.hit, opts.tokens)),
      total: ofType.length,
    });
  }
  return groups;
}
