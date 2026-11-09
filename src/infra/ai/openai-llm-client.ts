import { ValidationError } from "@/core/shared/errors";
import { postJson, type LlmClient } from "./llm-client";

const ENDPOINT = "https://api.openai.com/v1/chat/completions";

/** OpenAI Chat Completions, over plain fetch. */
export class OpenAiLlmClient implements LlmClient {
  constructor(
    private readonly model: string,
    private readonly apiKey: string,
  ) {}

  async complete(system: string, user: string): Promise<string> {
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
      choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
    } | null;

    const choice = data?.choices?.[0];
    if (choice?.message?.refusal) {
      throw new ValidationError(`A IA recusou o pedido: ${choice.message.refusal}`);
    }
    if (choice?.finish_reason === "length") {
      throw new ValidationError("A resposta da IA ficou longa demais e veio cortada. Tente um texto menor.");
    }
    return (choice?.message?.content ?? "").trim();
  }
}
