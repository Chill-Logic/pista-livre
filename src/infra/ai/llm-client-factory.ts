import { AnthropicLlmClient } from "./anthropic-llm-client";
import { GeminiLlmClient } from "./gemini-llm-client";
import type { AiConfig, LlmClient } from "./llm-client";
import { OpenAiLlmClient } from "./openai-llm-client";

/** The client of the configured provider (exhaustive on purpose). */
export function createLlmClient(config: AiConfig): LlmClient {
  switch (config.provider) {
    case "anthropic":
      return new AnthropicLlmClient(config.model, config.apiKey);
    case "openai":
      return new OpenAiLlmClient(config.model, config.apiKey);
    case "gemini":
      return new GeminiLlmClient(config.model, config.apiKey);
  }
}
