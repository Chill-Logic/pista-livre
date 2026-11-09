import type { AiTokenUsage } from "@/core/ai-usage/ai-usage.entity";
import { ValidationError } from "@/core/shared/errors";

/** Which LLM provider answers (chosen in Empresa › Integrações). */
export const AI_PROVIDERS = ["anthropic", "openai", "gemini"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/** The AI integration as stored (encrypted) in the DB. */
export interface AiConfig {
  provider: AiProvider;
  model: string;
  apiKey: string;
}

/** Why the text came (or didn't): the caller decides what to tell the user. */
export type LlmStopReason = "ok" | "max_tokens" | "refusal";

export interface LlmResult {
  text: string;
  /**
   * Tokens of the call, normalized. ALWAYS filled when the call reached the
   * provider — refused or cut short included, since it was billed anyway.
   */
  usage: AiTokenUsage;
  stopReason: LlmStopReason;
}

/**
 * One instruction + one input → the model's text and what it cost. Transport
 * errors (key, model, overload) come out as Portuguese ValidationErrors.
 */
export interface LlmClient {
  complete(system: string, user: string): Promise<LlmResult>;
}

/** Transient upstream statuses worth retrying (rate limit / overload / blip). */
const RETRYABLE = new Set([429, 500, 502, 503, 529]);
const MAX_ATTEMPTS = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * POST with retry/backoff on overload and network blips, for the providers
 * called over plain `fetch` (Gemini, OpenAI). A refusal that survives the
 * retries becomes a ValidationError with the provider's own detail.
 */
export async function postJson(url: string, headers: Record<string, string>, body: unknown) {
  const payload = JSON.stringify(body);
  let res: Response | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: payload,
      });
    } catch {
      res = null; // network blip — retryable
    }
    if (res?.ok) break;
    const retryable = !res || RETRYABLE.has(res.status);
    if (!retryable || attempt === MAX_ATTEMPTS) break;
    await sleep(700 * attempt); // 700ms, 1400ms
  }

  if (!res) {
    throw new ValidationError("Não foi possível falar com a IA. Verifique a conexão e tente novamente.");
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new ValidationError("A chave da IA foi recusada. Confira em Empresa › Integrações.");
    }
    if (res.status === 404) {
      throw new ValidationError("O provedor não encontrou esse modelo. Confira o nome em Empresa › Integrações.");
    }
    if (RETRYABLE.has(res.status)) {
      throw new ValidationError("A IA está sobrecarregada no momento. Tente novamente em alguns instantes.");
    }
    const detail = await res.text().catch(() => "");
    // Gemini says a bad key with a 400.
    if (/API_KEY_INVALID|API key not valid/i.test(detail)) {
      throw new ValidationError("A chave da IA foi recusada. Confira em Empresa › Integrações.");
    }
    throw new ValidationError(
      `A IA recusou a solicitação (HTTP ${res.status}).${detail ? ` ${detail.slice(0, 200)}` : ""}`,
    );
  }
  return res.json().catch(() => null) as Promise<unknown>;
}

/** Removes ```html … ``` fences a model sometimes wraps the output in. */
export function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fence = /^```(?:html)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  return (fence ? fence[1] : trimmed).trim();
}
