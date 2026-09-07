import type {
  VariableCatalogDto,
  VariableDto,
} from "@/core/contracts/variable-catalog.types";

/**
 * Client-side view of the document variable catalog: flattening, search and the
 * classification the editor highlight uses. Pure — no editor, no server.
 */

export type VariableTier = "curated" | "slot" | "raw";

export interface VariableItem extends VariableDto {
  groupKey: string;
  groupLabel: string;
  tier: VariableTier;
}

export interface CatalogSets {
  /** Every `{{variable}}` the catalog knows. */
  keys: Set<string>;
  /** Every `{{{slot}}}`. */
  slots: Set<string>;
}

/**
 * Flat, ordered list the picker renders and the keyboard walks: curated
 * variables per group, then the slots, then the raw (schema-derived) tier.
 */
export function flattenVariables(
  catalog: VariableCatalogDto | undefined,
): VariableItem[] {
  if (!catalog) return [];
  const curated = catalog.groups.flatMap((g) =>
    g.variables.map((v) => ({
      ...v,
      groupKey: g.key,
      groupLabel: g.label,
      tier: "curated" as const,
    })),
  );
  const slots = catalog.slots.map((s) => ({
    key: s.key,
    label: s.label,
    description: s.description,
    kind: "slot" as const,
    groupKey: "__slots",
    groupLabel: "Blocos",
    tier: "slot" as const,
  }));
  const raw = catalog.groups.flatMap((g) =>
    g.rawVariables.map((v) => ({
      ...v,
      groupKey: g.key,
      groupLabel: g.label,
      tier: "raw" as const,
    })),
  );
  return [...curated, ...slots, ...raw];
}

export function buildCatalogSets(
  catalog: VariableCatalogDto | undefined,
): CatalogSets {
  return {
    keys: new Set(
      (catalog?.groups ?? []).flatMap((g) =>
        [...g.variables, ...g.rawVariables].map((v) => v.key),
      ),
    ),
    slots: new Set((catalog?.slots ?? []).map((s) => s.key)),
  };
}

/** Accent- and case-insensitive, so "caucao" finds "Caução". */
function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Ranked filter: key prefix beats key substring beats label beats description. */
export function filterVariables(
  items: VariableItem[],
  query: string,
): VariableItem[] {
  const q = normalize(query.trim());
  if (!q) return items;

  const scored: { item: VariableItem; score: number; index: number }[] = [];
  items.forEach((item, index) => {
    const key = normalize(item.key);
    const label = normalize(item.label);
    const description = normalize(item.description ?? "");
    let score = -1;
    if (key.startsWith(q)) score = 0;
    else if (key.includes(q)) score = 1;
    else if (label.includes(q)) score = 2;
    else if (description.includes(q)) score = 3;
    if (score >= 0) scored.push({ item, score, index });
  });

  return scored
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((s) => s.item);
}

export type MustacheKind = "known" | "unknown" | "slot" | "helper" | "split";

/**
 * What a `{{…}}` occurrence is. Handlebars BLOCK syntax must never be flagged as
 * an error: the seeded templates use `{{#if}}`, `{{/if}}`, `{{#each}}` and
 * `{{this.label}}`, and painting those red would drown the real mistakes.
 */
export function classifyMustache(inner: string, sets: CatalogSets): MustacheKind {
  const key = inner.trim();
  // Block openers/closers, inverted sections, comments, partials, `else`.
  if (/^[#/^!>]/.test(key) || key === "else" || key.startsWith("else ")) {
    return "helper";
  }
  // Loop-local scope inside {{#each}}.
  if (key === "this" || key.startsWith("this.") || key.startsWith("@")) {
    return "helper";
  }
  if (sets.slots.has(key)) return "slot";
  if (sets.keys.has(key)) return "known";
  return "unknown";
}
