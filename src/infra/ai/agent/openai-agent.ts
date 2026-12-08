import { postJson } from "../llm-client";
import { OPENAI_CHAT_ENDPOINT, openAiUsage, type OpenAiChatUsage } from "../openai-llm-client";
import {
  DEFAULT_MAX_STEPS,
  attachmentCaption,
  textAttachmentBlock,
  toolFilesCaption,
  type AgentAttachment,
  type AgentRunInput,
  type AgentRunResult,
  type AgentStep, fullSystem } from "./agent";

type UserPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "file"; file: { filename: string; file_data: string } };

/** The files inline (images as data URLs, PDFs as files). */
function fileParts(files: AgentAttachment[]): UserPart[] {
  return files.map((f): UserPart => {
    if (f.mediaType === "text/plain") return { type: "text", text: textAttachmentBlock(f) };
    const dataUrl = `data:${f.mediaType};base64,${f.data.toString("base64")}`;
    return f.mediaType === "application/pdf"
      ? { type: "file", file: { filename: f.filename, file_data: dataUrl } }
      : { type: "image_url", image_url: { url: dataUrl } };
  });
}

/** Text alone, or the files (inline) + their caption + the text. */
function userContent(text: string, files: AgentAttachment[] | undefined): string | UserPart[] {
  if (!files?.length) return text;
  return [...fileParts(files), { type: "text", text: attachmentCaption(files) }, { type: "text", text }];
}

type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | UserPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

/** Agentic loop on OpenAI Chat Completions (function tools). */
export async function runOpenAiAgent(model: string, apiKey: string, input: AgentRunInput): Promise<AgentRunResult> {
  const tools = input.tools.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.inputSchema },
  }));
  const messages: ChatMessage[] = [
    { role: "system", content: fullSystem(input) },
    ...input.history.map(
      (h) =>
        (h.role === "user"
          ? { role: "user", content: userContent(h.text, h.attachments) }
          : { role: "assistant", content: h.text }) as ChatMessage,
    ),
    { role: "user", content: userContent(input.message, input.attachments) },
  ];
  const steps: AgentStep[] = [];
  const maxSteps = input.maxSteps ?? DEFAULT_MAX_STEPS;

  for (let round = 0; round <= maxSteps; round++) {
    const data = (await postJson(OPENAI_CHAT_ENDPOINT, { Authorization: `Bearer ${apiKey}` }, { model, messages, tools })) as
      | (OpenAiChatUsage & {
          choices?: {
            message?: { content?: string | null; refusal?: string | null; tool_calls?: ToolCall[] };
            finish_reason?: string;
          }[];
        })
      | null;
    await input.onUsage(openAiUsage(data, model));
    const choice = data?.choices?.[0];
    const text = (choice?.message?.content ?? "").trim();
    if (choice?.message?.refusal) return { reply: choice.message.refusal, steps, stopReason: "refusal" };
    const calls = choice?.message?.tool_calls ?? [];
    if (calls.length === 0) {
      return { reply: text, steps, stopReason: choice?.finish_reason === "length" ? "max_tokens" : "ok" };
    }
    if (round === maxSteps) return { reply: text, steps, stopReason: "max_steps" };

    messages.push({ role: "assistant", content: choice?.message?.content ?? null, tool_calls: calls });
    // A tool message only carries text: files a tool returned follow as a user turn.
    const returned: { tool: string; files: AgentAttachment[] }[] = [];
    for (const call of calls) {
      let args: unknown = {};
      try {
        args = JSON.parse(call.function.arguments || "{}");
      } catch {
        args = null;
      }
      const outcome =
        args === null
          ? { ok: false, content: "Argumentos inválidos (JSON malformado)." }
          : await input.execute(call.function.name, args);
      steps.push({ tool: call.function.name, ok: outcome.ok });
      messages.push({ role: "tool", tool_call_id: call.id, content: outcome.content });
      const files = "files" in outcome ? outcome.files : undefined;
      if (outcome.ok && files?.length) returned.push({ tool: call.function.name, files });
    }
    for (const r of returned) {
      messages.push({ role: "user", content: [...fileParts(r.files), { type: "text", text: toolFilesCaption(r.tool, r.files) }] });
    }
  }
  return { reply: "", steps, stopReason: "max_steps" };
}
