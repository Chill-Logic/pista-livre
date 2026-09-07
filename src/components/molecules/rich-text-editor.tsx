"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { posToDOMRect } from "@tiptap/core";
import { exitSuggestion } from "@tiptap/suggestion";
import {
  Bold,
  Braces,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Undo2,
} from "lucide-react";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/atoms/popover";
import {
  VariablePicker,
  type VariablePickerHandle,
  type VariableSelection,
} from "@/components/molecules/variable-picker";
import type { VariableCatalogDto } from "@/core/contracts/variable-catalog.types";
import { buildCatalogSets } from "@/lib/editor/variable-catalog";
import { VariableHighlight } from "@/lib/editor/variable-highlight";
import {
  VariableSuggestion,
  variableSuggestionKey,
  type VariableTriggerState,
} from "@/lib/editor/variable-suggestion";
import { cn } from "@/lib/utils";

const ToolbarButton = forwardRef<
  HTMLButtonElement,
  {
    onClick?: () => void;
    active?: boolean;
    title: string;
    children: React.ReactNode;
  } & React.ComponentPropsWithoutRef<"button">
>(function ToolbarButton(
  { onClick, active, title, children, className, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground",
        active && "bg-accent text-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
});

function Toolbar({
  editor,
  catalog,
  onInsert,
}: {
  editor: Editor;
  catalog?: VariableCatalogDto;
  onInsert: (selection: VariableSelection) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  return (
    <div className="flex flex-wrap items-center gap-1 border-b bg-muted/40 p-1">
      <ToolbarButton
        title="Negrito"
        active={editor.isActive("bold")}
        onClick={() => editor.chain().focus().toggleBold().run()}
      >
        <Bold className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton
        title="Itálico"
        active={editor.isActive("italic")}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      >
        <Italic className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton
        title="Título"
        active={editor.isActive("heading", { level: 2 })}
        onClick={() =>
          editor.chain().focus().toggleHeading({ level: 2 }).run()
        }
      >
        <Heading2 className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton
        title="Lista"
        active={editor.isActive("bulletList")}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      >
        <List className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton
        title="Lista numerada"
        active={editor.isActive("orderedList")}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      >
        <ListOrdered className="h-4 w-4" />
      </ToolbarButton>

      {catalog ? (
        <>
          <span className="mx-1 h-5 w-px bg-border" />
          <Popover
            open={open}
            onOpenChange={(next) => {
              setOpen(next);
              if (!next) setQuery("");
            }}
          >
            <PopoverTrigger asChild>
              <ToolbarButton title="Inserir variável" active={open}>
                <Braces className="h-4 w-4" />
              </ToolbarButton>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="w-96 p-0"
              // Radix restores focus to the trigger button on close, which would
              // land the user's next keystroke on the toolbar instead of the
              // document — and a block insert leaves the caret waiting to be
              // typed into. Keep the focus the insertion chain just set.
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                editor.commands.focus();
              }}
            >
              <VariablePicker
                catalog={catalog}
                query={query}
                onQueryChange={setQuery}
                onSelect={(selection) => {
                  onInsert(selection);
                  setOpen(false);
                  setQuery("");
                  // Radix shuffles focus while the popover closes (its search
                  // input is still mounted through the exit animation), so take
                  // the caret back once that settled — otherwise the next
                  // keystroke never reaches the document, and a block insert
                  // leaves the caret waiting to be typed into.
                  // Radix leaves focus on the picker's search box while the
                  // popover closes, so the next keystroke would never reach the
                  // document — and a block insert leaves the caret waiting to
                  // be typed into. Notes on the two choices here:
                  //  - setTimeout, not requestAnimationFrame: rAF is throttled
                  //    in a background tab and the focus would never come back.
                  //  - view.focus(), not commands.focus(): the latter early
                  //    returns while the editor still believes it is focused.
                  setTimeout(() => editor.view.focus());
                }}
              />
            </PopoverContent>
          </Popover>
        </>
      ) : null}

      <span className="mx-1 h-5 w-px bg-border" />
      <ToolbarButton
        title="Desfazer"
        onClick={() => editor.chain().focus().undo().run()}
      >
        <Undo2 className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton
        title="Refazer"
        onClick={() => editor.chain().focus().redo().run()}
      >
        <Redo2 className="h-4 w-4" />
      </ToolbarButton>
    </div>
  );
}

/**
 * WYSIWYG editor (TipTap). `content` seeds it once; on every keystroke it emits
 * the HTML via `onChange`. To REPLACE the content externally (e.g. after the AI
 * rewrites the contract) bump `reload` — a change to it re-seeds the editor with
 * the current `value` without disturbing normal typing.
 *
 * Passing `catalog` turns it into a TEMPLATE editor: `{{variables}}` get
 * highlighted (unknown ones flagged), the toolbar gains an insert button and
 * typing `{{` opens the same picker inline. Omit it and nothing changes.
 */
export function RichTextEditor({
  value,
  onChange,
  className,
  reload,
  catalog,
}: {
  value: string;
  onChange: (html: string) => void;
  className?: string;
  reload?: number;
  catalog?: VariableCatalogDto;
}) {
  const sets = useMemo(() => buildCatalogSets(catalog), [catalog]);
  // Read through a ref so the extension list stays stable (a new list would
  // recreate the editor and lose the caret/history).
  const setsRef = useRef(sets);
  const keyHandlerRef = useRef<((event: KeyboardEvent) => boolean) | null>(
    null,
  );
  const pickerRef = useRef<VariablePickerHandle>(null);
  const hasCatalog = Boolean(catalog);

  const extensions = useMemo(
    () =>
      hasCatalog
        ? [
            StarterKit,
            VariableHighlight.configure({ getSets: () => setsRef.current }),
            VariableSuggestion.configure({ keyHandlerRef }),
          ]
        : [StarterKit],
    // Deliberately stable: `hasCatalog` never flips for a mounted editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const editor = useEditor({
    extensions,
    content: value,
    immediatelyRender: false,
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
    editorProps: {
      attributes: {
        class: cn(
          "tiptap min-h-64 max-h-[60vh] overflow-y-auto px-3 py-2 text-sm focus:outline-none",
          "[&_h1]:text-lg [&_h1]:font-bold [&_h2]:mt-3 [&_h2]:font-semibold",
          "[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2",
          className,
        ),
      },
    },
  });

  // Catalog arrived (or changed): repaint the highlight. This dispatches a
  // transaction with NO steps, so it neither fires onUpdate nor lands in undo.
  useEffect(() => {
    setsRef.current = sets;
    editor?.commands.updateDecorations("variableHighlight");
  }, [sets, editor]);

  // External re-seed: only when `reload` changes (not on each keystroke).
  useEffect(() => {
    if (!editor || reload === undefined) return;
    editor.commands.setContent(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload]);

  // Inline `{{` state. The plugin is the single source of truth, but we
  // subscribe to `transaction` by hand instead of using `useEditorState`: that
  // hook only re-renders when the doc changes (a keystroke reaching the parent
  // form), and exiting the suggestion is a transaction with NO steps — the
  // popup would stay stuck open on Escape.
  const [trigger, setTrigger] = useState<VariableTriggerState | null>(null);

  useEffect(() => {
    if (!editor) return;
    const sync = () => {
      const state = variableSuggestionKey.getState(editor.state);
      const next: VariableTriggerState | null = state?.active
        ? {
            from: state.range.from,
            to: state.range.to,
            query: state.query ?? "",
          }
        : null;
      setTrigger((prev) =>
        prev?.from === next?.from &&
        prev?.to === next?.to &&
        prev?.query === next?.query
          ? prev
          : next,
      );
    };
    editor.on("transaction", sync);
    sync();
    return () => {
      editor.off("transaction", sync);
    };
  }, [editor]);

  const triggerRef = useRef(trigger);
  triggerRef.current = trigger;
  // The editor is null on the first render (immediatelyRender: false), so the
  // anchor getter must read it from a ref — capturing it in the closure would
  // freeze that initial null and pin the popup to the viewport corner.
  const editorRef = useRef(editor);
  editorRef.current = editor;

  // Virtual anchor: recomputed on every call, so it survives scroll and resize.
  const anchorRef = useRef({
    getBoundingClientRect: () => {
      const t = triggerRef.current;
      const e = editorRef.current;
      return t && e ? posToDOMRect(e.view, t.from, t.to) : new DOMRect();
    },
  });

  /**
   * Inserts a snippet and leaves the caret BETWEEN its two halves, so a block
   * (`{{#if x}}` … `{{/if}}`) is ready to be filled in. One text insertion, so
   * a single undo removes the whole thing.
   */
  const insertSelection = useCallback(
    (selection: VariableSelection, range?: { from: number; to: number }) => {
      if (!editor) return;
      const text = selection.before + selection.after;
      const target = range ?? {
        from: editor.state.selection.from,
        to: editor.state.selection.to,
      };
      editor
        .chain()
        .focus()
        .insertContentAt(target, { type: "text", text })
        .setTextSelection(target.from + selection.before.length)
        .run();
    },
    [editor],
  );

  const insertAtCursor = useCallback(
    (selection: VariableSelection) => insertSelection(selection),
    [insertSelection],
  );

  const insertAtTrigger = useCallback(
    (selection: VariableSelection) => {
      const t = triggerRef.current;
      if (!t) return;
      insertSelection(selection, { from: t.from, to: t.to });
      // The text now ends in `}}`, so the trigger stops matching and the plugin
      // deactivates in the same transaction — no explicit close needed.
    },
    [insertSelection],
  );

  // Bridge: the ProseMirror plugin routes keys to whatever the picker exposes.
  useLayoutEffect(() => {
    keyHandlerRef.current = (event) =>
      pickerRef.current?.onKeyDown(event) ?? false;
  });

  if (!editor) return null;

  return (
    <div className="rounded-md border bg-background">
      <Toolbar editor={editor} catalog={catalog} onInsert={insertAtCursor} />
      <EditorContent editor={editor} />

      {catalog ? (
        <Popover open={Boolean(trigger)}>
          <PopoverAnchor virtualRef={anchorRef} />
          <PopoverContent
            side="bottom"
            align="start"
            sideOffset={6}
            className="w-96 p-0"
            // The caret must stay in the editor while the popup is open.
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            // Radix listens for Escape on the document in the capture phase, so
            // ProseMirror never sees it and the suggestion plugin would stay
            // active with the popup stuck open. Close it from here instead.
            onEscapeKeyDown={() =>
              exitSuggestion(editor.view, variableSuggestionKey)
            }
            onInteractOutside={() =>
              exitSuggestion(editor.view, variableSuggestionKey)
            }
          >
            <VariablePicker
              ref={pickerRef}
              catalog={catalog}
              query={trigger?.query ?? ""}
              onSelect={insertAtTrigger}
              id="pl-vars-inline"
            />
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  );
}
