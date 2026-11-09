import Anthropic from "@anthropic-ai/sdk";
import { anthropicFallback, anthropicUsage, toDomainError } from "../anthropic-llm-client";
import { AGENT_MAX_TOKENS, DEFAULT_MAX_STEPS, type AgentRunInput, type AgentRunResult, type AgentStep } from "./agent";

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
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...input.history.map((h) => ({ role: h.role, content: h.text })),
    { role: "user", content: input.message },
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
          system: input.system,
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
      results.push({ type: "tool_result", tool_use_id: call.id, content: outcome.content, is_error: !outcome.ok });
    }
    messages.push({ role: "user", content: results });
  }
  return { reply: "", steps, stopReason: "max_steps" };
}
