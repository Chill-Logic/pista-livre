import { createLlmClient } from "@/infra/ai/llm-client-factory";
import type { AiConfig, LlmResult } from "@/infra/ai/llm-client";

/**
 * WhatsApp group, right after the bot answered someone: that person goes on
 * talking without calling it again ("e o contrato dela?"). The bridge only
 * forwards such a message as a candidate (`addressed: false`); this tiny call
 * decides whether it is for the bot or for the people of the group. When in
 * doubt, silence: a bot that butts into a conversation between colleagues is
 * worse than one that needs to be called again.
 */

/** The small model of the provider (the configured one when there is no smaller). */
export function continuationModel(config: AiConfig): AiConfig {
  return config.provider === "anthropic" ? { ...config, model: "claude-haiku-5-5" } : config;
}

const SYSTEM = [
  'Você decide se uma mensagem num grupo de WhatsApp da equipe de uma locadora é dirigida ao assistente "Livrinho" (um bot) ou às outras pessoas do grupo. O Livrinho acabou de conversar com quem escreveu. Responda só com JSON: {"comigo": true|false}.',
  "true = continua a conversa com o Livrinho: responde ao que ele perguntou, pede mais alguma coisa a ele, corrige, complementa ou detalha o pedido feito a ele, pergunta sobre a resposta dele (\"e o contrato dela?\", \"e da semana passada?\", \"não, o outro\", \"o 2\", \"manda o pix\").",
  "false = fala com outra pessoa do grupo (cita alguém pelo nome, \"tu viu isso?\", pede algo a um colega), comenta a resposta com os colegas, muda para um assunto entre as pessoas, ou é só reação/agradecimento sem pedido (\"kkk\", \"boa\", \"valeu\", \"show\").",
  "Na dúvida, false.",
].join("\n");

export interface ContinuationInput {
  /** The group's last lines ("[hh:mm] Nome: texto"), the bot's replies as "Livrinho". */
  history: { role: "user" | "assistant"; text: string }[];
  /** Who wrote the message now. */
  speaker: string;
  message: string;
}

/** The prompt: the last lines (short) and the message under judgement. */
export function continuationPrompt({ history, speaker, message }: ContinuationInput): string {
  const lines = history
    .slice(-8)
    .map((h) => (h.role === "assistant" ? `Livrinho: ${h.text}` : h.text).slice(0, 400));
  return [
    lines.length ? `Últimas mensagens do grupo:\n${lines.join("\n")}` : null,
    `Mensagem nova de ${speaker}: ${message.slice(0, 600)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The classifier's JSON → for the bot? Anything odd = no (silence). */
export function parseContinuation(text: string): boolean {
  try {
    const json = /\{[\s\S]*\}/.exec(text)?.[0] ?? "";
    return (JSON.parse(json) as { comigo?: unknown }).comigo === true;
  } catch {
    return false;
  }
}

/** Best-effort: a failure means silence (the person can always call the bot). */
export async function classifyContinuation(
  config: AiConfig,
  input: ContinuationInput,
  onUsage: (usage: LlmResult["usage"]) => Promise<void>,
): Promise<boolean> {
  try {
    const result = await createLlmClient(continuationModel(config)).complete(SYSTEM, continuationPrompt(input));
    await onUsage(result.usage);
    return parseContinuation(result.text);
  } catch (error) {
    console.warn("[ai] whatsapp continuation:", (error as Error).message);
    return false;
  }
}
