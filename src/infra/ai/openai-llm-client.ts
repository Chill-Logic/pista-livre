import { tokenCount } from "@/core/ai-usage/ai-usage.entity";
import { postJson, type LlmClient, type LlmResult } from "./llm-client";

const ENDPOINT = "https://api.openai.com/v1/chat/completions";

/** OpenAI Chat Completions, over plain fetch. */
export class OpenAiLlmClient implements LlmClient {
  constructor(
    private readonly model: string,
    private readonly apiKey: string,
  ) {}

  async complete(system: string, user: string): Promise<LlmResult> {
    // No temperature: newer models only take the default.
    const data = (await postJson(
      ENDPOINT,
      { Authorization: `Bearer ${this.apiKey}` },
      {
        model: this.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      },
    )) as {
      id?: string;
      model?: string;
      choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
      };
    } | null;

    const choice = data?.choices?.[0];
    // Cached tokens come INSIDE prompt_tokens: split them (they cost less).
    const prompt = tokenCount(data?.usage?.prompt_tokens);
    const cached = Math.min(tokenCount(data?.usage?.prompt_tokens_details?.cached_tokens), prompt);
    return {
      text: (choice?.message?.content ?? "").trim(),
      usage: {
        model: data?.model ?? this.model,
        inputTokens: prompt - cached,
        outputTokens: tokenCount(data?.usage?.completion_tokens),
        cacheReadTokens: cached,
        cacheCreationTokens: 0,
        requestId: data?.id ?? null,
      },
      stopReason: choice?.message?.refusal
        ? "refusal"
        : choice?.finish_reason === "length"
          ? "max_tokens"
          : "ok",
    };
  }
}
