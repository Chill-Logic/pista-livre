import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import { findVariableTrigger } from "./variable-trigger";

/**
 * Opens the variable picker when the user types `{{`.
 *
 * We keep @tiptap/suggestion for its state machine (IME/composing, the
 * dismissed-range bookkeeping that stops Escape from re-opening on the next
 * keystroke, the decoration over the active range) but not for rendering: the
 * popup is read off this plugin's state with `useEditorState` and drawn by the
 * same <VariablePicker> the toolbar button uses. That is what makes the two
 * entry points behave identically, and it avoids a second React root.
 */

export interface VariableTriggerState {
  from: number;
  to: number;
  query: string;
}

/**
 * The part of @tiptap/suggestion's plugin state we read. The library does not
 * export its state type, so this mirrors the fields we depend on.
 */
export interface SuggestionState {
  active: boolean;
  range: { from: number; to: number };
  query: string | null;
  text: string | null;
}

/** One key per module: plugin state is per EditorState, so the four editors on
 *  the template page never collide. */
export const variableSuggestionKey = new PluginKey<SuggestionState>(
  "variableSuggestion",
);

export interface VariableSuggestionOptions {
  /** Filled by React; returns true when the picker consumed the key. */
  keyHandlerRef: { current: ((event: KeyboardEvent) => boolean) | null };
}

export const VariableSuggestion = Extension.create<VariableSuggestionOptions>({
  name: "variableSuggestion",
  // Ahead of StarterKit's keymaps, so Enter picks an item instead of splitting
  // the block while the popup is open.
  priority: 200,

  addOptions() {
    return { keyHandlerRef: { current: null } };
  },

  addProseMirrorPlugins() {
    const keyHandlerRef = this.options.keyHandlerRef;

    return [
      Suggestion({
        editor: this.editor,
        pluginKey: variableSuggestionKey,
        char: "{{",
        allowSpaces: false,
        allowedPrefixes: null,
        startOfLine: false,
        findSuggestionMatch: findVariableTrigger,
        decorationTag: "span",
        decorationClass: "pl-var-typing",
        minQueryLength: 0,
        // Items live in React (the picker owns filtering); the plugin is only
        // used for trigger state and key routing.
        items: () => [],
        render: () => ({
          onKeyDown: ({ event }) => keyHandlerRef.current?.(event) ?? false,
        }),
      }),
    ];
  },
});
