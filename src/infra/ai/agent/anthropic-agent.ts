import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { anthropicFallback, anthropicUsage, toDomainError } from "../anthropic-llm-client";
import {
  AGENT_MAX_TOKENS,
  DEFAULT_MAX_STEPS,
  attachmentCaption,
  toolFilesCaption,
  type AgentAttachment,
  type AgentRunInput,
  type AgentRunResult,
  type AgentStep,
} from "./agent";

/** The file lives at Anthropic only while it's needed (deleted after; this is the backstop). */
const FILE_TTL_SECONDS = 3600;

type Source = { type: "file"; file_id: string } | { type: "base64"; data: string };

/**
 * Sends the attachments ONCE through the Files API (the loop resends the
 * history every step: a file_id instead of megabytes); falls back to inline
 * base64 if the upload fails. Returns the sources and a cleanup.
 */
async function prepareFiles(client: Anthropic, files: AgentAttachment[]) {
  const sources = new Map<string, Source>();
  const uploaded: string[] = [];
  for (const file of files) {
    // Text (from a Word file) goes inline as a text document: nothing to upload.
    if (sources.has(file.id) || file.mediaType === "text/plain") continue;
    try {
      const meta = await client.files.upload({
        file: await toFile(file.data, file.filename, { type: file.mediaType }),
        expires_in_seconds: FILE_TTL_SECONDS,
      });
      uploaded.push(meta.id);
      sources.set(file.id, { type: "file", file_id: meta.id });
    } catch (error) {
      console.warn("[ai-agent] Files API indisponível, anexo vai inline:", (error as Error).message);
      sources.set(file.id, { type: "base64", data: file.data.toString("base64") });
    }
  }
  const cleanup = async () => {
    // LGPD: a CNH doesn't stay at the provider after the answer.
    await Promise.all(uploaded.map((id) => client.files.delete(id).catch(() => undefined)));
  };
  return { sources, cleanup };
}

function fileBlocks(files: AgentAttachment[] | undefined, sources: Map<string, Source>): Anthropic.Beta.BetaContentBlockParam[] {
  if (!files?.length) return [];
  const blocks: Anthropic.Beta.BetaContentBlockParam[] = files.map((f) => {
    if (f.mediaType === "text/plain") {
      return {
        type: "document",
        title: f.filename,
        source: { type: "text", media_type: "text/plain", data: f.data.toString("utf8") },
      };
    }
    const source = sources.get(f.id)!;
    if (f.mediaType === "application/pdf") {
      return {
        type: "document",
        title: f.filename,
        source:
          source.type === "file"
            ? { type: "file", file_id: source.file_id }
            : { type: "base64", media_type: "application/pdf", data: source.data },
      };
    }
    return {
      type: "image",
      source:
        source.type === "file"
          ? { type: "file", file_id: source.file_id }
          : { type: "base64", media_type: f.mediaType, data: source.data },
    };
  });
  return [...blocks, { type: "text", text: attachmentCaption(files) }];
}

/**
 * Manual agentic loop on the Messages API: the model calls tools, we run them
 * (permission + audit in `execute`) and send the results back, until it ends
 * its turn. The assistant's `content` goes back WHOLE (thinking included).
 */
export async function runAnthropicAgent(model: string, apiKey: string, input: AgentRunInput): Promise<AgentRunResult> {
  const client = new Anthropic({ apiKey, maxRetries: 2 });
  const tools: Anthropic.Beta.BetaTool[] = input.tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema as Anthropic.Beta.BetaTool["input_schema"],
  }));
  const allFiles = [...input.history.flatMap((h) => h.attachments ?? []), ...(input.attachments ?? [])];
  const { sources, cleanup } = await prepareFiles(client, allFiles);
  const later: (() => Promise<void>)[] = [];
  // Files a tool returns go up the same way (once), and are deleted after the answer too.
  const addFiles = async (files: AgentAttachment[]) => {
    const fresh = files.filter((f) => !sources.has(f.id));
    if (!fresh.length) return;
    const more = await prepareFiles(client, fresh);
    for (const [id, source] of more.sources) sources.set(id, source);
    later.push(more.cleanup);
  };
  try {
    return await loop(client, model, input, tools, sources, addFiles);
  } finally {
    await cleanup();
    await Promise.all(later.map((c) => c()));
  }
}

async function loop(
  client: Anthropic,
  model: string,
  input: AgentRunInput,
  tools: Anthropic.Beta.BetaTool[],
  sources: Map<string, Source>,
  addFiles: (files: AgentAttachment[]) => Promise<void>,
): Promise<AgentRunResult> {
  const userContent = (text: string, files: AgentAttachment[] | undefined) =>
    files?.length ? [...fileBlocks(files, sources), { type: "text" as const, text }] : text;
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...input.history.map((h) => ({
      role: h.role,
      content: h.role === "user" ? userContent(h.text, h.attachments) : h.text,
    })),
    { role: "user", content: userContent(input.message, input.attachments) },
  ];
  const steps: AgentStep[] = [];
  const maxSteps = input.maxSteps ?? DEFAULT_MAX_STEPS;

  for (let round = 0; round <= maxSteps; round++) {
    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await client.beta.messages
        .stream({
          model,
          max_tokens: AGENT_MAX_TOKENS,
          // Prompt caching (Anthropic only caches what is marked): the tools
          // (~18k tokens) + the stable instructions are one prefix, read at
          // ~10% of the price by every request with the same tools within
          // 5 min; the per-request context goes after the marker. The
          // top-level marker caches the conversation so far: each loop round
          // reads the previous one instead of paying the history again.
          system: [
            { type: "text", text: input.system, cache_control: { type: "ephemeral" } },
            ...(input.systemContext ? [{ type: "text" as const, text: input.systemContext }] : []),
          ],
          cache_control: { type: "ephemeral" },
          tools,
          messages,
          ...anthropicFallback(model),
        })
        .finalMessage();
    } catch (error) {
      throw toDomainError(error, model);
    }
    await input.onUsage(anthropicUsage(message));

    const text = message.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("")
      .trim();
    if (message.stop_reason === "refusal") return { reply: text, steps, stopReason: "refusal" };
    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      continue;
    }
    const calls = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (calls.length === 0) {
      return { reply: text, steps, stopReason: message.stop_reason === "max_tokens" ? "max_tokens" : "ok" };
    }
    // A tool input cut off at max_tokens may parse as a partial object: don't run it.
    if (message.stop_reason === "max_tokens") return { reply: text, steps, stopReason: "max_tokens" };
    if (round === maxSteps) return { reply: text, steps, stopReason: "max_steps" };

    messages.push({ role: "assistant", content: message.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const call of calls) {
      const outcome = await input.execute(call.name, call.input);
      steps.push({ tool: call.name, ok: outcome.ok });
      if (outcome.ok && outcome.files?.length) {
        await addFiles(outcome.files);
        const blocks = fileBlocks(outcome.files, sources).filter(
          (b): b is Anthropic.Beta.BetaImageBlockParam | Anthropic.Beta.BetaRequestDocumentBlock =>
            b.type === "image" || b.type === "document",
        );
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          content: [{ type: "text", text: outcome.content }, ...blocks, { type: "text", text: toolFilesCaption(call.name, outcome.files) }],
        });
        continue;
      }
      results.push({ type: "tool_result", tool_use_id: call.id, content: outcome.content, is_error: !outcome.ok });
    }
    messages.push({ role: "user", content: results });
  }
  return { reply: "", steps, stopReason: "max_steps" };
}
