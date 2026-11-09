import type { AiTokenUsage } from "@/core/ai-usage/ai-usage.entity";
import { tokenCount } from "@/core/ai-usage/ai-usage.entity";
import { postJson, type LlmClient, type LlmResult } from "./llm-client";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export const GEMINI_ENDPOINT = ENDPOINT;

export interface GeminiUsageMeta {
  responseId?: string;
  modelVersion?: string;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    cachedContentTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

/** Tokens of one generateContent response, normalized. */
export function geminiUsage(data: GeminiUsageMeta | null, model: string): AiTokenUsage {
  const meta = data?.usageMetadata;
  // Cached tokens come INSIDE the prompt count; thinking is billed as output.
  const prompt = tokenCount(meta?.promptTokenCount);
  const cached = Math.min(tokenCount(meta?.cachedContentTokenCount), prompt);
  return {
    model: data?.modelVersion ?? model,
    inputTokens: prompt - cached,
    outputTokens: tokenCount(meta?.candidatesTokenCount) + tokenCount(meta?.thoughtsTokenCount),
    cacheReadTokens: cached,
    cacheCreationTokens: 0,
    requestId: data?.responseId ?? null,
  };
}

/** Gemini (Google Generative Language REST API), over plain fetch. */
export class GeminiLlmClient implements LlmClient {
  constructor(
    private readonly model: string,
    private readonly apiKey: string,
  ) {}

  async complete(system: string, user: string): Promise<LlmResult> {
    const url = `${ENDPOINT}/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const data = (await postJson(url, {}, {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.1, topP: 0.9 },
    })) as {
      responseId?: string;
      modelVersion?: string;
      candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
      promptFeedback?: { blockReason?: string };
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        cachedContentTokenCount?: number;
        thoughtsTokenCount?: number;
      };
    } | null;

    const finish = data?.candidates?.[0]?.finishReason;
    return {
      text: (data?.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? "")
        .join("")
        .trim(),
      usage: geminiUsage(data, this.model),
      stopReason: data?.promptFeedback?.blockReason || finish === "SAFETY"
        ? "refusal"
        : finish === "MAX_TOKENS"
          ? "max_tokens"
          : "ok",
    };
  }
}
