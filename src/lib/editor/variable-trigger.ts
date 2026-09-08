import type { SuggestionMatch, Trigger } from "@tiptap/suggestion";

/**
 * `{{` trigger detection, replacing @tiptap/suggestion's default matcher, whose
 * built-in regex misbehaves for a two-character brace trigger:
 *
 *  - `allowedPrefixes` defaults to `[" "]`, so `valor{{` would never fire;
 *  - `}` is not excluded from the query, so parking the caret right after a
 *    finished `{{customer.name}}` re-opens the popup on "no match";
 *  - it reads a single text node and knows nothing about `{{{` (the slot form).
 */

/**
 * Anchored at the caret → matches the LAST opening, no need to scan all of them.
 *
 * Two shapes for the query: a block (`#each`, and after its name a space plus
 * the path it takes) or a plain path. `#` must be allowed or typing `{{#` would
 * stop matching and close the popup exactly when the user is reaching for a
 * conditional; the space branch is what keeps a hand-typed `{{#each ` offering
 * the lists instead of dead-ending.
 */
const TRIGGER_RE = /(\{\{\{?)(#\w*(?:\s+[\w.[\]]*)?|[\w.[\]]*)$/;

// Must match variable-highlight: one char per inline leaf keeps offsets aligned.
const LEAF = "￼";

export function findVariableTrigger({ $position }: Trigger): SuggestionMatch {
  const parent = $position.parent;
  if (!parent.isTextblock || parent.type.spec.code) return null;

  const offset = $position.parentOffset;
  const before = parent.textBetween(0, offset, undefined, LEAF);
  const match = TRIGGER_RE.exec(before);
  if (!match) return null;

  // start() is the block's content start, so + the match index inside it.
  const from = $position.start() + match.index;
  let to = $position.pos;

  // Swallow a `}}`/`}}}` sitting to the right: re-opening the picker in the
  // middle of an existing variable then REPLACES it instead of nesting braces.
  const after = parent.textBetween(offset, parent.content.size, undefined, LEAF);
  const closing = /^\}\}\}?/.exec(after);
  if (closing) to += closing[0].length;

  return { range: { from, to }, query: match[2], text: match[0] };
}
