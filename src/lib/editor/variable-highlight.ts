import { Decoration, Extension } from "@tiptap/core";
import { Mark as PMMark, type Node as PMNode } from "@tiptap/pm/model";
import {
  classifyMustache,
  type CatalogSets,
  type MustacheKind,
} from "./variable-catalog";

/**
 * Highlights `{{variable}}` occurrences inside the template editor.
 *
 * Decoration only — never a node or a mark: `getHTML()` must keep emitting the
 * literal `{{customer.name}}` because Handlebars merges the stored HTML string.
 * (Wrapping variables in nodes would also risk the round-trip damage that
 * already forced the signature block out of the editor.)
 */

// Triple first (ordered alternation); `[^{}]` stops a match spanning mustaches.
const MUSTACHE_RE = /\{\{\{([^{}]*)\}\}\}|\{\{([^{}]*)\}\}/g;

// One char per inline leaf node keeps string offsets aligned with PM positions.
const LEAF = "￼";

const KIND_CLASS: Record<MustacheKind, string> = {
  known: "pl-var",
  slot: "pl-var pl-var--slot",
  helper: "pl-var pl-var--helper",
  unknown: "pl-var pl-var--error",
  split: "pl-var pl-var--split",
};

const KIND_TITLE: Record<MustacheKind, string> = {
  known: "Variável do modelo",
  slot: "Bloco substituído ao gerar o documento",
  helper: "Sintaxe do modelo (condição, repetição)",
  unknown: "Variável desconhecida — vai sair em branco no documento",
  split:
    "A formatação está partindo a variável — remova negrito/itálico do trecho",
};

/**
 * True when the whole range carries the same marks. A variable split by
 * formatting (`<strong>{{customer.</strong>name}}`) reaches Handlebars with the
 * tag inside the braces and breaks the merge, so it is flagged as an error.
 */
function hasUniformMarks(block: PMNode, from: number, to: number): boolean {
  let first: readonly PMMark[] | null = null;
  let uniform = true;
  block.nodesBetween(from, to, (child) => {
    if (!child.isInline) return true;
    if (first === null) first = child.marks;
    else if (!PMMark.sameSet(first, child.marks)) uniform = false;
    return false;
  });
  return uniform;
}

export interface VariableHighlightOptions {
  /** Read live, so the catalog can arrive/change without recreating the editor. */
  getSets: () => CatalogSets;
}

export const VariableHighlight = Extension.create<VariableHighlightOptions>({
  name: "variableHighlight",

  addOptions() {
    return {
      getSets: () => ({
        keys: new Set(),
        slots: new Set(),
        itemKeys: new Set(),
      }),
    };
  },

  addDecorations() {
    const getSets = this.options.getSets;

    return {
      // Rescan on every doc change: one regex pass over a contract-sized doc is
      // negligible, and an edit can create or destroy a variable anywhere.
      create: ({ state }) => {
        const sets = getSets();
        const decorations: Decoration[] = [];

        state.doc.descendants((node, pos) => {
          if (!node.isTextblock) return true; // keep descending (lists, quotes)
          if (node.type.spec.code) return false; // `{{` in a code block is text

          const text = node.textBetween(
            0,
            node.content.size,
            undefined,
            LEAF,
          );

          for (const match of text.matchAll(MUSTACHE_RE)) {
            const start = match.index;
            const end = start + match[0].length;
            const inner = match[1] ?? match[2] ?? "";
            const kind: MustacheKind = hasUniformMarks(node, start, end)
              ? classifyMustache(inner, sets)
              : "split";

            // Offsets are block-content relative → +1 for the block's own token.
            decorations.push(
              Decoration.Inline(pos + 1 + start, pos + 1 + end, {
                class: KIND_CLASS[kind],
                title: KIND_TITLE[kind],
              }),
            );
          }

          return false; // inline children are already covered
        });

        return decorations;
      },
    };
  },
});
