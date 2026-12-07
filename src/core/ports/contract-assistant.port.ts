import type { AiCallTrace } from "../ai-usage/ai-usage.entity";

/**
 * Port: AI assistant that personalizes a contract/minuta. The default template
 * covers most cases; when a rental has bespoke agreements ("acordos com o
 * cliente"), the operator writes them in free text and the assistant rewrites
 * the generated contract HTML to reflect them. HUMAN-IN-THE-LOOP: the output is
 * always reviewed/edited in the WYSIWYG editor before it is frozen into a PDF.
 *
 * Domain-agnostic: it knows nothing about Anthropic/OpenAI/Gemini. Which one
 * answers is configured in Empresa › Integrações (see infra/ai). Reusable for
 * the minuta/proposal flow too.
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
  /** Who asked and from where: the call's tokens/cost are recorded against it. */
  trace: AiCallTrace;
}

export interface ContractAssistant {
  /**
   * Whether the assistant is configured (provider, model and key saved). The
   * UI gates on this so nothing breaks when it's off.
   */
  isEnabled(): Promise<boolean>;
  /** One tiny live call with the saved settings → a message for the screen. */
  testConnection(trace: AiCallTrace): Promise<string>;
  /**
   * Rewrites the given contract HTML applying the operator's instructions and
   * returns new HTML. Throws a domain error (surfaced to the UI) on failure or
   * when disabled. NEVER persists anything — the caller reviews before saving.
   */
  personalize(input: ContractPersonalizeInput): Promise<string>;
  /**
   * The review by AI (contract-ai-review.ts builds the prompt and reads the
   * answer): the model's raw text, or null when no AI is configured. Throws
   * on a failed call — the caller decides that it does not block.
   */
  review(input: { system: string; user: string; trace: AiCallTrace }): Promise<string | null>;
}
