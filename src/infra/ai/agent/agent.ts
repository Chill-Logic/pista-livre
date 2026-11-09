import type { AiTokenUsage } from "@/core/ai-usage/ai-usage.entity";
import type { AiToolInputSchema } from "@/core/ai-tools/ai-tool.entity";

/** A tool as the model sees it. */
export interface AgentTool {
  name: string;
  description: string;
  inputSchema: AiToolInputSchema;
}

/** Earlier turns of the conversation, as plain text (provider-neutral). */
export interface AgentHistoryItem {
  role: "user" | "assistant";
  text: string;
}

export interface AgentRunInput {
  system: string;
  history: AgentHistoryItem[];
  message: string;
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

/** Room for a tool call that carries a whole contract. */
export const AGENT_MAX_TOKENS = 16000;
