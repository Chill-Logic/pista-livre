import { postJson } from "../llm-client";
import { GEMINI_ENDPOINT, geminiUsage, type GeminiUsageMeta } from "../gemini-llm-client";
import {
  DEFAULT_MAX_STEPS,
  attachmentCaption,
  textAttachmentBlock,
  toolFilesCaption,
  type AgentAttachment,
  type AgentRunInput,
  type AgentRunResult,
  type AgentStep, fullSystem } from "./agent";

type Part = {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  thought?: boolean;
  thoughtSignature?: string;
};
type Content = { role: "user" | "model"; parts: Part[] };

/** A file inline; the text of a Word file goes as text. */
function filePart(f: AgentAttachment): Part {
  return f.mediaType === "text/plain"
    ? { text: textAttachmentBlock(f) }
    : { inlineData: { mimeType: f.mediaType, data: f.data.toString("base64") } };
}

/** The files (inline) + their caption + the text. */
function userParts(text: string, files: AgentAttachment[] | undefined): Part[] {
  if (!files?.length) return [{ text }];
  return [
    ...files.map(filePart),
    { text: attachmentCaption(files) },
    { text },
  ];
}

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
    ...input.history.map(
      (h) =>
        (h.role === "assistant"
          ? { role: "model", parts: [{ text: h.text }] }
          : { role: "user", parts: userParts(h.text, h.attachments) }) as Content,
    ),
    { role: "user", parts: userParts(input.message, input.attachments) },
  ];
  const steps: AgentStep[] = [];
  const maxSteps = input.maxSteps ?? DEFAULT_MAX_STEPS;

  for (let round = 0; round <= maxSteps; round++) {
    const data = (await postJson(url, {}, {
      systemInstruction: { parts: [{ text: fullSystem(input) }] },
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
    const returned: Part[] = [];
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
      if (outcome.ok && outcome.files?.length) {
        returned.push(
          ...outcome.files.map(filePart),
          { text: toolFilesCaption(call.name, outcome.files) },
        );
      }
    }
    responses.push(...returned);
    contents.push({ role: "user", parts: responses });
  }
  return { reply: "", steps, stopReason: "max_steps" };
}
