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
  type VariableItem,
} from "@/lib/editor/variable-catalog";
import { cn } from "@/lib/utils";

export interface VariablePickerHandle {
  /** Returns true when the key was consumed (the caller must preventDefault). */
  onKeyDown: (event: KeyboardEvent) => boolean;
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
    onSelect: (item: VariableItem) => void;
    id?: string;
  }
>(function VariablePicker(
  { catalog, query, onQueryChange, onSelect, id = "pl-vars" },
  ref,
) {
  const all = useMemo(() => flattenVariables(catalog), [catalog]);
  const [showRaw, setShowRaw] = useState(false);
  const searching = query.trim().length > 0;

  // The raw tier is collapsed by default, but a search always looks in it —
  // that is what makes a brand-new column discoverable.
  const items = useMemo(
    () =>
      filterVariables(all, query).filter(
        (i) => i.tier !== "raw" || showRaw || searching,
      ),
    [all, query, showRaw, searching],
  );

  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [query, showRaw]);

  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    itemRefs.current[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const optionId = (index: number) => `${id}-opt-${index}`;

  const handleKey = useCallback(
    (event: KeyboardEvent) => {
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
          onSelect(items[active]);
          return true;
        default:
          return false; // Escape belongs to the suggestion plugin
      }
    },
    [items, active, onSelect],
  );

  useImperativeHandle(ref, () => ({ onKeyDown: handleKey }), [handleKey]);

  let lastHeading = "";

  return (
    <div className="flex max-h-80 flex-col">
      {onQueryChange ? (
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
                onClick={() => onSelect(item)}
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

      {!searching ? (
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
