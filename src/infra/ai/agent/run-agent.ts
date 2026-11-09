import type { AiConfig } from "../llm-client";
import type { AgentRunInput, AgentRunResult } from "./agent";
import { runAnthropicAgent } from "./anthropic-agent";
import { runGeminiAgent } from "./gemini-agent";
import { runOpenAiAgent } from "./openai-agent";

/** The agentic loop of the configured provider (exhaustive on purpose). */
export function runAgent(config: AiConfig, input: AgentRunInput): Promise<AgentRunResult> {
  switch (config.provider) {
    case "anthropic":
      return runAnthropicAgent(config.model, config.apiKey, input);
    case "openai":
      return runOpenAiAgent(config.model, config.apiKey, input);
    case "gemini":
      return runGeminiAgent(config.model, config.apiKey, input);
  }
}
