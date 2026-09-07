"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronRight } from "lucide-react";
import { Input } from "@/components/atoms/input";
import type { VariableCatalogDto } from "@/core/contracts/variable-catalog.types";
import {
  filterVariables,
  flattenVariables,
  pathsFor,
  splitBlockQuery,
  type VariableItem,
} from "@/lib/editor/variable-catalog";
import { cn } from "@/lib/utils";

export interface VariablePickerHandle {
  /** Returns true when the key was consumed (the caller must preventDefault). */
  onKeyDown: (event: KeyboardEvent) => boolean;
}

/** What a pick resolves to: a plain variable, or a block wrapped around a path. */
export interface VariableSelection {
  /** Text before the caret. */
  before: string;
  /** Text after the caret (empty for a plain variable). */
  after: string;
}

export function selectionFor(
  item: VariableItem,
  path?: VariableItem,
): VariableSelection {
  if (item.tier === "block" && item.block) {
    return {
      before: item.block.opener.replace("%s", path?.key ?? ""),
      after: item.block.closer,
    };
  }
  return { before: variableText(item), after: "" };
}

/**
 * The literal text a variable inserts.
 *
 * A plain variable ALWAYS gets the double stache, even when the picker was
 * opened by typing `{{{` — in Handlebars the triple form means "do not escape
 * HTML", so on a data field a customer named "Bar & Cia <Ltda>" would inject
 * markup and lose text in the PDF. The triple form is reserved for slots, which
 * are whole HTML blocks substituted before the merge.
 */
export function variableText(item: VariableItem): string {
  return item.tier === "slot"
    ? "{{{" + item.key + "}}}"
    : "{{" + item.key + "}}";
}

/**
 * The variable list, shared by the toolbar button and the inline `{{`
 * autocomplete so both behave identically.
 *
 * Deliberately NOT cmdk: inline, focus stays in the editor, so keystrokes never
 * reach a Command input and its own selection machinery would fight ours. This
 * is the ARIA pattern for a listbox driven from outside — `aria-activedescendant`
 * with the focus elsewhere.
 *
 * `onQueryChange` present = standalone (renders its own search box); absent =
 * inline (the query is whatever was typed after `{{`).
 */
export const VariablePicker = forwardRef<
  VariablePickerHandle,
  {
    catalog: VariableCatalogDto;
    query: string;
    onQueryChange?: (query: string) => void;
    onSelect: (selection: VariableSelection) => void;
    id?: string;
  }
>(function VariablePicker(
  { catalog, query, onQueryChange, onSelect, id = "pl-vars" },
  ref,
) {
  const all = useMemo(() => flattenVariables(catalog), [catalog]);
  const [showRaw, setShowRaw] = useState(false);
  // Step 2 of a block pick: which variable fills `{{#if …}}` / `{{#each …}}`.
  const [clickedBlock, setClickedBlock] = useState<VariableItem | null>(null);
  const searching = query.trim().length > 0;

  // The same step 2 is reached by typing the block out: `{{#each ` already says
  // which block it is, so offer its paths instead of dead-ending.
  const typedBlock = useMemo(() => splitBlockQuery(query), [query]);
  const pendingBlock = clickedBlock ?? typedBlock?.block ?? null;

  // The raw tier is collapsed by default, but a search always looks in it —
  // that is what makes a brand-new column discoverable.
  const items = useMemo(() => {
    const needs = pendingBlock?.block?.needs;
    if (needs) {
      const paths = pathsFor(all, needs);
      // A clicked block has no query of its own (inline there is no input);
      // a typed one carries the partial path after the block name.
      return clickedBlock ? paths : filterVariables(paths, typedBlock?.rest ?? "");
    }
    return filterVariables(all, query).filter(
      (i) => i.tier !== "raw" || showRaw || searching,
    );
  }, [all, query, showRaw, searching, pendingBlock, clickedBlock, typedBlock]);

  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [query, showRaw, pendingBlock]);
  // Leaving step 2 by editing the query must not keep a stale clicked block.
  useEffect(() => setClickedBlock(null), [query]);

  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    itemRefs.current[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const optionId = (index: number) => `${id}-opt-${index}`;

  const pick = useCallback(
    (item: VariableItem) => {
      if (pendingBlock) {
        onSelect(selectionFor(pendingBlock, item));
        setClickedBlock(null);
        return;
      }
      if (item.tier === "block" && item.block?.needs) {
        setClickedBlock(item); // ask which variable it applies to
        return;
      }
      onSelect(selectionFor(item));
    },
    [pendingBlock, onSelect],
  );

  const handleKey = useCallback(
    (event: KeyboardEvent) => {
      // Only a CLICKED block can be backed out of; a typed one is undone by
      // editing the text itself.
      if (event.key === "Backspace" && clickedBlock && !query) {
        setClickedBlock(null);
        return true;
      }
      if (!items.length) return false;
      switch (event.key) {
        case "ArrowDown":
          setActive((i) => (i + 1) % items.length);
          return true;
        case "ArrowUp":
          setActive((i) => (i - 1 + items.length) % items.length);
          return true;
        case "Home":
          setActive(0);
          return true;
        case "End":
          setActive(items.length - 1);
          return true;
        case "Enter":
        case "Tab":
          pick(items[active]);
          return true;
        default:
          return false; // Escape belongs to the suggestion plugin
      }
    },
    [items, active, pick, clickedBlock, query],
  );

  useImperativeHandle(ref, () => ({ onKeyDown: handleKey }), [handleKey]);

  let lastHeading = "";

  return (
    <div className="flex max-h-80 flex-col">
      {pendingBlock ? (
        <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2 text-xs">
          <span className="font-medium text-foreground">
            {pendingBlock.label}
          </span>
          <span className="text-muted-foreground">
            {pendingBlock.block?.needs === "list"
              ? "— escolha a lista a repetir"
              : "— escolha o campo a testar"}
          </span>
        </div>
      ) : null}
      {onQueryChange && !pendingBlock ? (
        <div className="border-b p-1">
          <Input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (handleKey(e.nativeEvent)) e.preventDefault();
            }}
            placeholder="Buscar variável…"
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls={id}
            aria-activedescendant={items.length ? optionId(active) : undefined}
            className="border-0 shadow-none focus-visible:ring-0"
          />
        </div>
      ) : null}

      <div
        id={id}
        role="listbox"
        aria-label="Variáveis disponíveis"
        aria-activedescendant={items.length ? optionId(active) : undefined}
        className="overflow-y-auto p-1"
      >
        {items.map((item, index) => {
          const heading =
            item.tier === "raw"
              ? `${item.groupLabel} — campos do cadastro`
              : item.groupLabel;
          const showHeading = heading !== lastHeading;
          lastHeading = heading;
          return (
            <div key={`${item.tier}:${item.key}`}>
              {showHeading ? (
                <div className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {heading}
                </div>
              ) : null}
              <div
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                ref={(el) => {
                  itemRefs.current[index] = el;
                }}
                onMouseEnter={() => setActive(index)}
                // Keep the caret in the editor: a mousedown here would blur it.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(item)}
                className={cn(
                  "cursor-pointer rounded-sm px-2 py-1.5",
                  index === active && "bg-accent text-accent-foreground",
                )}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{item.label}</span>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    {variableText(item)}
                  </span>
                </div>
                {item.description ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {item.description}
                  </p>
                ) : null}
                {item.example ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    ex.: {item.example}
                  </p>
                ) : null}
              </div>
            </div>
          );
        })}

        {items.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">
            Nenhuma variável encontrada.
          </p>
        ) : null}
      </div>

      {!searching && !pendingBlock ? (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setShowRaw((v) => !v)}
          className="flex items-center gap-1 border-t px-3 py-2 text-left text-xs text-muted-foreground hover:text-foreground"
        >
          <ChevronRight
            className={cn("h-3 w-3 transition-transform", showRaw && "rotate-90")}
          />
          {showRaw ? "Ocultar" : "Mostrar"} todos os campos do cadastro
        </button>
      ) : null}
    </div>
  );
});
