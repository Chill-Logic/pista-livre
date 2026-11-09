import type { AiTokenUsage } from "./ai-usage.entity";

/**
 * LLM prices per model, in USD per 1 MILLION tokens. Named constants — update
 * by hand when a provider changes its pricing. Resolved by PREFIX of the model
 * id, so date suffixes (claude-haiku-4-5-2025…) fall on the same price.
 *
 * ⚠️ Reference values, standard tier (no batch). Check the provider's invoice
 * before using them for a business decision.
 */
interface ModelPrice {
  input: number;
  output: number;
  /** Tokens read from the prompt cache. */
  cacheRead: number;
  /** Tokens written to the prompt cache. */
  cacheCreation: number;
}

/**
 * ⚠️ ORDER MATTERS: the first prefix that matches wins. More specific prefixes
 * go before shorter ones (`claude-opus-5-5` before `claude-opus-5`), or a new
 * model silently inherits another one's price.
 */
const PRICE_PER_MTOK: Array<{ prefix: string; price: ModelPrice }> = [
  // --- Anthropic ---
  { prefix: "claude-fable-5", price: { input: 10, output: 50, cacheRead: 0.25, cacheCreation: 12.5 } },
  { prefix: "claude-opus-5-5", price: { input: 4, output: 20, cacheRead: 0.2, cacheCreation: 5 } },
  { prefix: "claude-opus-5", price: { input: 5, output: 25, cacheRead: 0.5, cacheCreation: 6.25 } },
  { prefix: "claude-opus-4", price: { input: 5, output: 25, cacheRead: 0.5, cacheCreation: 6.25 } },
  { prefix: "claude-sonnet-5", price: { input: 2, output: 10, cacheRead: 0.2, cacheCreation: 2.5 } },
  { prefix: "claude-sonnet-4", price: { input: 3, output: 15, cacheRead: 0.3, cacheCreation: 3.75 } },
  // Prompts up to 100K tokens (above: $0.50/$2.50 — a contract doesn't get there).
  { prefix: "claude-haiku-5-5", price: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheCreation: 0.125 } },
  { prefix: "claude-haiku", price: { input: 1, output: 5, cacheRead: 0.1, cacheCreation: 1.25 } },

  // --- OpenAI ---
  { prefix: "gpt-6-luna", price: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheCreation: 0 } },
  { prefix: "gpt-6.1-sol", price: { input: 2, output: 10, cacheRead: 0.1, cacheCreation: 0 } },
  { prefix: "gpt-6-sol", price: { input: 2, output: 10, cacheRead: 0.2, cacheCreation: 0 } },
  { prefix: "gpt-5.4-nano", price: { input: 0.2, output: 1.25, cacheRead: 0.02, cacheCreation: 0 } },
  { prefix: "gpt-5.4-mini", price: { input: 0.75, output: 4.5, cacheRead: 0.075, cacheCreation: 0 } },
  { prefix: "gpt-4o-mini", price: { input: 0.15, output: 0.6, cacheRead: 0.075, cacheCreation: 0 } },

  // --- Google ---
  // ⚠️ The Flash doubles on 2027-01-01 (0.75→1.50 in / 3.75→7.50 out): revisit then.
  { prefix: "gemini-3.8-flash", price: { input: 0.75, output: 3.75, cacheRead: 0.075, cacheCreation: 0 } },
  { prefix: "gemini-3.5-flash-lite", price: { input: 0.3, output: 2.5, cacheRead: 0.03, cacheCreation: 0 } },
  { prefix: "gemini-3.1-flash-lite", price: { input: 0.25, output: 1.5, cacheRead: 0.025, cacheCreation: 0 } },
  { prefix: "gemini-2.0-flash", price: { input: 0.1, output: 0.4, cacheRead: 0.025, cacheCreation: 0 } },
];

/** Conservative default (Haiku 4.5 tier) for a model not in the table. */
const DEFAULT_PRICE: ModelPrice = { input: 1, output: 5, cacheRead: 0.1, cacheCreation: 1.25 };

/** Warns once per model — not on every call. */
const warnedModels = new Set<string>();

function resolvePrice(model: string | null): ModelPrice {
  if (!model) return DEFAULT_PRICE;
  // "anthropic/claude-…" or "models/gemini-…" → the bare id.
  const id = model.includes("/") ? model.split("/").pop()! : model;
  const match = PRICE_PER_MTOK.find((p) => id.startsWith(p.prefix));
  if (match) return match.price;

  // Silence here is expensive: a cheap model missing from the table inherits
  // the default and shows no savings — the very number that decides a model
  // switch comes out wrong, and nobody notices.
  if (!warnedModels.has(id)) {
    warnedModels.add(id);
    console.warn(
      `[ai-pricing] Modelo '${id}' fora da tabela de preços — custo calculado com o preço padrão. Adicione o prefixo em PRICE_PER_MTOK.`,
    );
  }
  return DEFAULT_PRICE;
}

/** Cost in USD of one call, from its normalized tokens. */
export function computeCostUsd(usage: AiTokenUsage): number {
  const p = resolvePrice(usage.model);
  const cost =
    (usage.inputTokens * p.input +
      usage.outputTokens * p.output +
      usage.cacheReadTokens * p.cacheRead +
      usage.cacheCreationTokens * p.cacheCreation) /
    1_000_000;
  // 6 decimals, like the Decimal(12,6) column.
  return Math.round(cost * 1_000_000) / 1_000_000;
}
