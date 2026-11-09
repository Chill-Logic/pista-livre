import { ValidationError } from "@/core/shared/errors";
import { postJson, type LlmClient } from "./llm-client";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** Gemini (Google Generative Language REST API), over plain fetch. */
export class GeminiLlmClient implements LlmClient {
  constructor(
    private readonly model: string,
    private readonly apiKey: string,
  ) {}

  async complete(system: string, user: string): Promise<string> {
    const url = `${ENDPOINT}/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const data = (await postJson(url, {}, {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.1, topP: 0.9 },
    })) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      promptFeedback?: { blockReason?: string };
    } | null;

    const blocked = data?.promptFeedback?.blockReason;
    if (blocked) throw new ValidationError(`A IA bloqueou o conteúdo (${blocked}).`);
    return (data?.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? "")
      .join("")
      .trim();
  }
}
