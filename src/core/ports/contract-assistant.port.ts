/**
 * Port: AI assistant that personalizes a contract/minuta. The default template
 * covers most cases; when a rental has bespoke agreements ("acordos com o
 * cliente"), the operator writes them in free text and the assistant rewrites
 * the generated contract HTML to reflect them. HUMAN-IN-THE-LOOP: the output is
 * always reviewed/edited in the WYSIWYG editor before it is frozen into a PDF.
 *
 * Domain-agnostic: it knows nothing about Gemini/OpenAI. The concrete adapter
 * (see infra/ai) is wired in the container, so the provider can be swapped in
 * one line. Reusable for the minuta/proposal flow too.
 */
export interface ContractPersonalizeInput {
  /** Current contract/minuta HTML (merged draft, possibly already hand-edited). */
  html: string;
  /** Free-text operator instructions: acordos, cláusulas extras, ajustes. */
  instructions: string;
  /** Optional short grounding context (cliente/veículo/locação). */
  context?: string;
  /**
   * Document kind. "contract" (default) protects the title/party-qualification
   * zones; "proposal" (minuta/apresentação) has no such fixed zones — the whole
   * document is edited under the same minimal-diff discipline.
   */
  mode?: "contract" | "proposal";
}

export interface ContractAssistant {
  /**
   * Whether the assistant is configured (e.g. API key present). The UI and the
   * server action gate on this so nothing breaks when it's off.
   */
  readonly enabled: boolean;
  /**
   * Rewrites the given contract HTML applying the operator's instructions and
   * returns new HTML. Throws a domain error (surfaced to the UI) on failure or
   * when disabled. NEVER persists anything — the caller reviews before saving.
   */
  personalize(input: ContractPersonalizeInput): Promise<string>;
}
