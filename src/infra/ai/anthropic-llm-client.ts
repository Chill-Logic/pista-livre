import Anthropic from "@anthropic-ai/sdk";
import { ValidationError } from "@/core/shared/errors";
import type { LlmClient } from "./llm-client";

/**
 * Models that take the server-side refusal fallback (`fallbacks: "default"`):
 * if a safety classifier declines, the API re-runs the request on a fallback
 * model inside the same call instead of failing.
 */
const FALLBACK_MODELS = new Set([
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
]);

/** A whole contract comes back as HTML: room for it, streamed (no HTTP timeout). */
const MAX_TOKENS = 32000;

/** Anthropic (Claude) through the official SDK. */
export class AnthropicLlmClient implements LlmClient {
  private readonly client: Anthropic;

  constructor(
    private readonly model: string,
    apiKey: string,
  ) {
    // The SDK retries 408/409/429/5xx and connection errors on its own.
    this.client = new Anthropic({ apiKey, maxRetries: 2 });
  }

  async complete(system: string, user: string): Promise<string> {
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await this.client.beta.messages
        .stream({
          model: this.model,
          max_tokens: MAX_TOKENS,
          system,
          messages: [{ role: "user", content: user }],
          ...(FALLBACK_MODELS.has(this.model)
            ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
            : {}),
        })
        .finalMessage();
    } catch (error) {
      throw toDomainError(error, this.model);
    }

    if (message.stop_reason === "refusal") {
      throw new ValidationError("A IA recusou o pedido. Reescreva as instruções e tente de novo.");
    }
    if (message.stop_reason === "max_tokens") {
      throw new ValidationError("A resposta da IA ficou longa demais e veio cortada. Tente um texto menor.");
    }
    return message.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("")
      .trim();
  }
}

/** Most specific first: the SDK's typed errors → Portuguese for the screen. */
function toDomainError(error: unknown, model: string): Error {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new ValidationError("A chave da IA foi recusada. Confira em Empresa › Integrações.");
  }
  if (error instanceof Anthropic.NotFoundError) {
    return new ValidationError(`O modelo "${model}" não existe na Anthropic. Confira o nome em Empresa › Integrações.`);
  }
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.OverloadedError) {
    return new ValidationError("A IA está sobrecarregada no momento. Tente novamente em alguns instantes.");
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new ValidationError(`A IA recusou a solicitação: ${error.message.slice(0, 200)}`);
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new ValidationError("Não foi possível falar com a IA. Verifique a conexão e tente novamente.");
  }
  if (error instanceof Anthropic.APIError) {
    return new ValidationError(`A IA recusou a solicitação (HTTP ${error.status ?? "?"}).`);
  }
  return error instanceof Error ? error : new Error(String(error));
}
