import { postJson } from "../llm-client";
import { GEMINI_ENDPOINT, geminiUsage, type GeminiUsageMeta } from "../gemini-llm-client";
import { DEFAULT_MAX_STEPS, type AgentRunInput, type AgentRunResult, type AgentStep } from "./agent";

type Part = {
  text?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  thought?: boolean;
  thoughtSignature?: string;
};
type Content = { role: "user" | "model"; parts: Part[] };

/**
 * Agentic loop on Gemini generateContent (function declarations). The model's
 * `content` goes back INTACT (thought signatures ride along in its parts).
 */
export async function runGeminiAgent(model: string, apiKey: string, input: AgentRunInput): Promise<AgentRunResult> {
  const url = `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const functionDeclarations = input.tools.map((t) => ({
    name: t.name,
    description: t.description,
    // A tool with no parameters must not send an empty object schema.
    ...(Object.keys(t.inputSchema.properties).length ? { parameters: t.inputSchema } : {}),
  }));
  const contents: Content[] = [
    ...input.history.map((h) => ({ role: h.role === "assistant" ? "model" : "user", parts: [{ text: h.text }] }) as Content),
    { role: "user", parts: [{ text: input.message }] },
  ];
  const steps: AgentStep[] = [];
  const maxSteps = input.maxSteps ?? DEFAULT_MAX_STEPS;

  for (let round = 0; round <= maxSteps; round++) {
    const data = (await postJson(url, {}, {
      systemInstruction: { parts: [{ text: input.system }] },
      contents,
      tools: [{ functionDeclarations }],
    })) as (GeminiUsageMeta & {
      candidates?: { content?: Content; finishReason?: string }[];
      promptFeedback?: { blockReason?: string };
    }) | null;
    await input.onUsage(geminiUsage(data, model));
    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const text = parts
      .filter((p) => p.text && !p.thought)
      .map((p) => p.text)
      .join("")
      .trim();
    if (data?.promptFeedback?.blockReason || candidate?.finishReason === "SAFETY") {
      return { reply: text, steps, stopReason: "refusal" };
    }
    const calls = parts.filter((p) => p.functionCall);
    if (calls.length === 0) {
      return { reply: text, steps, stopReason: candidate?.finishReason === "MAX_TOKENS" ? "max_tokens" : "ok" };
    }
    if (round === maxSteps) return { reply: text, steps, stopReason: "max_steps" };

    contents.push({ role: "model", parts });
    const responses: Part[] = [];
    for (const part of calls) {
      const call = part.functionCall!;
      const outcome = await input.execute(call.name, call.args ?? {});
      steps.push({ tool: call.name, ok: outcome.ok });
      responses.push({
        functionResponse: {
          ...(call.id ? { id: call.id } : {}),
          name: call.name,
          response: outcome.ok ? { result: outcome.content } : { error: outcome.content },
        },
      });
    }
    contents.push({ role: "user", parts: responses });
  }
  return { reply: "", steps, stopReason: "max_steps" };
}
