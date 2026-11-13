import type { AiTokenUsage } from "@/core/ai-usage/ai-usage.entity";
import type { AiToolInputSchema } from "@/core/ai-tools/ai-tool.entity";

/** A tool as the model sees it. */
export interface AgentTool {
  name: string;
  description: string;
  inputSchema: AiToolInputSchema;
}

/** A file the person attached (image or PDF), as the model reads it. */
export interface AgentAttachment {
  /** The Document id (the model is told it, to refer to the file in tools). */
  id: string;
  filename: string;
  mediaType: AgentAttachmentType;
  data: Buffer;
}

/** What every provider reads: photos and PDFs. */
export const AGENT_ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type AgentAttachmentType = (typeof AGENT_ATTACHMENT_TYPES)[number];

/** Earlier turns of the conversation, as plain text (provider-neutral). */
export interface AgentHistoryItem {
  role: "user" | "assistant";
  text: string;
  /** Files sent with that (user) message: the model sees them again. */
  attachments?: AgentAttachment[];
}

/** Tells the model which file is which (ids for the tools). */
export function attachmentCaption(files: AgentAttachment[]): string {
  return files.map((f, i) => `[Anexo ${i + 1}: "${f.filename}" · anexo_id ${f.id}]`).join("\n");
}

export interface AgentRunInput {
  /** The STABLE instructions (same for every request of this kind): cached by the providers that cache. */
  system: string;
  /** What changes per request (today, the screen, the ids open): after the stable part, outside the cache marker. */
  systemContext?: string;
  history: AgentHistoryItem[];
  message: string;
  /** Files sent with this message. */
  attachments?: AgentAttachment[];
  tools: AgentTool[];
  /** Runs one tool call (permission + audit live there) → what the model reads back. */
  execute: (name: string, input: unknown) => Promise<{ ok: boolean; content: string }>;
  /** Every model round trip is billed: record it (best-effort, never throws). */
  onUsage: (usage: AiTokenUsage) => Promise<void>;
  maxSteps?: number;
}

export interface AgentStep {
  tool: string;
  ok: boolean;
}

export interface AgentRunResult {
  reply: string;
  steps: AgentStep[];
  stopReason: "ok" | "refusal" | "max_tokens" | "max_steps";
}

export const DEFAULT_MAX_STEPS = 10;

/** The whole system text, for providers with automatic prefix caching (stable part first). */
export function fullSystem(input: Pick<AgentRunInput, "system" | "systemContext">): string {
  return input.systemContext ? `${input.system}\n${input.systemContext}` : input.system;
}

/** Room for a tool call that carries a whole contract. */
export const AGENT_MAX_TOKENS = 16000;
