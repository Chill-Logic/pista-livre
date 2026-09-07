import type {
  VariableCatalogDto,
  VariableDto,
} from "@/core/contracts/variable-catalog.types";

/**
 * Client-side view of the document variable catalog: flattening, search and the
 * classification the editor highlight uses. Pure — no editor, no server.
 */

export type VariableTier = "curated" | "slot" | "raw" | "item" | "block";

export interface VariableItem extends VariableDto {
  groupKey: string;
  groupLabel: string;
  tier: VariableTier;
  /** Only on `tier: "block"` — how to build the snippet (see BLOCKS). */
  block?: BlockDef;
}

/**
 * Handlebars block syntax offered by the picker. This is editor knowledge, not
 * document data, so it lives here rather than in the catalog.
 *
 * Every block is inserted INLINE as `opener` + caret + `closer` (a single text
 * node, one undo step). The user breaks lines afterwards if they want the
 * multi-paragraph shape.
 */
export interface BlockDef {
  /** Text before the caret; `%s` is replaced by the chosen path. */
  opener: string;
  /** Text after the caret. */
  closer: string;
  /**
   * Which variables can fill `%s`. "list" = only `kind: "list"` (each),
   * "any" = any variable, undefined = the snippet takes no path.
   */
  needs?: "any" | "list";
}

export const BLOCKS: (VariableDto & { block: BlockDef })[] = [
  {
    key: "#if",
    label: "Se … então",
    description:
      "Mostra o trecho só quando o campo estiver preenchido. Ex.: exibir a cor do veículo apenas se houver cor cadastrada.",
    kind: "text",
    block: { opener: "{{#if %s}}", closer: "{{/if}}", needs: "any" },
  },
  {
    key: "#unless",
    label: "Se NÃO … então",
    description: "O contrário do “Se”: mostra o trecho quando o campo estiver vazio.",
    kind: "text",
    block: { opener: "{{#unless %s}}", closer: "{{/unless}}", needs: "any" },
  },
  {
    key: "#each",
    label: "Repetir para cada item",
    description:
      "Repete o trecho para cada item de uma lista (ex.: uma linha por parcela da caução).",
    kind: "list",
    block: { opener: "{{#each %s}}", closer: "{{/each}}", needs: "list" },
  },
  {
    key: "else",
    label: "Senão",
    description: "Alternativa dentro de um “Se”. Use entre a abertura e o fechamento.",
    kind: "text",
    block: { opener: "{{else}}", closer: "" },
  },
];

export interface CatalogSets {
  /** Every `{{variable}}` the catalog knows. */
  keys: Set<string>;
  /** Every `{{{slot}}}`. */
  slots: Set<string>;
  /** Declared loop-element fields, e.g. "this.amount". */
  itemKeys: Set<string>;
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
  // Fields of a list element, addressed as `this.x` inside `{{#each}}`.
  const items = catalog.groups.flatMap((g) =>
    g.variables.flatMap((v) =>
      (v.itemFields ?? []).map((f) => ({
        ...f,
        key: `this.${f.key}`,
        groupKey: `item:${v.key}`,
        groupLabel: `Dentro de {{#each ${v.key}}}`,
        tier: "item" as const,
      })),
    ),
  );
  const blocks = BLOCKS.map((b) => ({
    ...b,
    groupKey: "__blocks",
    groupLabel: "Condições e repetições",
    tier: "block" as const,
  }));
  const raw = catalog.groups.flatMap((g) =>
    g.rawVariables.map((v) => ({
      ...v,
      groupKey: g.key,
      groupLabel: g.label,
      tier: "raw" as const,
    })),
  );
  return [...curated, ...items, ...blocks, ...slots, ...raw];
}

/**
 * Splits a hand-typed block query: "#each caution.inst" → the each block plus
 * the partial path. Returns null while the block name is still being typed
 * (no space yet), so the block list keeps filtering normally.
 */
export function splitBlockQuery(
  query: string,
): { block: VariableItem; rest: string } | null {
  const m = /^(#\w+)\s+(.*)$/.exec(query.trimStart());
  if (!m) return null;
  const def = BLOCKS.find((b) => b.key === m[1]);
  if (!def?.block.needs) return null;
  return {
    block: {
      ...def,
      groupKey: "__blocks",
      groupLabel: "Condições e repetições",
      tier: "block",
    },
    rest: m[2],
  };
}

/** Variables a block's `%s` may be filled with. */
export function pathsFor(
  items: VariableItem[],
  needs: "any" | "list",
): VariableItem[] {
  return items.filter(
    (i) =>
      (i.tier === "curated" || i.tier === "raw" || i.tier === "item") &&
      (needs === "any" || i.kind === "list"),
  );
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
    itemKeys: new Set(
      (catalog?.groups ?? []).flatMap((g) =>
        g.variables.flatMap((v) =>
          (v.itemFields ?? []).map((f) => `this.${f.key}`),
        ),
      ),
    ),
  };
}

/** Accent- and case-insensitive, so "caucao" finds "Caução". */
function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Ranked filter. A LABEL prefix outranks a key substring on purpose: typing
 * "se" must surface the "Se … então" block, not every key that happens to
 * contain "se" ("company.repre[se]ntative").
 */
export function filterVariables(
  items: VariableItem[],
  query: string,
): VariableItem[] {
  const q = normalize(query.trim());
  if (!q) return items;

  // A query starting with "#" is reaching for block syntax, so match keys only:
  // otherwise every variable whose description mentions `{{#each …}}` shows up.
  const keysOnly = q.startsWith("#");

  const scored: { item: VariableItem; score: number; index: number }[] = [];
  items.forEach((item, index) => {
    const key = normalize(item.key);
    const label = normalize(item.label);
    const description = normalize(item.description ?? "");
    let score = -1;
    if (key.startsWith(q)) score = 0;
    else if (keysOnly) score = -1;
    else if (label.startsWith(q)) score = 1;
    else if (key.includes(q)) score = 2;
    else if (label.includes(q)) score = 3;
    else if (description.includes(q)) score = 4;
    if (score >= 0) scored.push({ item, score, index });
  });

  return scored
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((s) => s.item);
}

export type MustacheKind = "known" | "unknown" | "slot" | "helper" | "split";

/** Block openers we understand; anything else is not a registered helper. */
const BLOCK_OPENER = /^#(if|unless|each|with)\s+(.+)$/;

/**
 * What a `{{…}}` occurrence is.
 *
 * Block syntax is NOT blindly neutral: the path inside `{{#if x}}` /
 * `{{#each x}}` is validated like any other variable, so a typo in a condition
 * is caught instead of silently making the whole section disappear. Closers,
 * `{{else}}`, comments and partials carry no path and stay neutral.
 */
export function classifyMustache(inner: string, sets: CatalogSets): MustacheKind {
  const key = inner.trim();

  // Closers, inverted sections, comments, partials, `else`: no path to check.
  if (/^[/!>^]/.test(key) || key === "else" || key.startsWith("else ")) {
    return "helper";
  }

  const opener = BLOCK_OPENER.exec(key);
  if (opener) {
    // Validate the path the block iterates/tests. Extra args (subexpressions,
    // helper params) are not something this renderer supports, so only the
    // first token is considered.
    const path = opener[2].trim().split(/\s+/)[0];
    if (sets.itemKeys.has(path)) return "helper";
    if (path.startsWith("this.") || path === "this" || path.startsWith("@")) {
      return "helper"; // loop-local, cannot be checked without the enclosing each
    }
    return sets.keys.has(path) ? "helper" : "unknown";
  }

  // A `{{#foo}}` that is not one of the known blocks: the renderer registers no
  // custom helpers, so it would render nothing.
  if (key.startsWith("#")) return "unknown";

  if (sets.itemKeys.has(key)) return "known";
  // Undeclared loop-local: we cannot know the enclosing {{#each}} from a single
  // paragraph, so stay neutral rather than risk a false error.
  if (key === "this" || key.startsWith("this.") || key.startsWith("@")) {
    return "helper";
  }

  if (sets.slots.has(key)) return "slot";
  if (sets.keys.has(key)) return "known";
  return "unknown";
}
