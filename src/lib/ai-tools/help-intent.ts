import { createLlmClient } from "@/infra/ai/llm-client-factory";
import type { AiConfig, LlmResult } from "@/infra/ai/llm-client";

/** What the person asked for besides the answer (the chat shows the help on screen). */
export interface HelpIntent {
  /** "como você sabe?", "de onde veio isso?", "cadê isso no sistema?"… */
  where: boolean;
  /** "me ensina a cadastrar", "quero fazer eu mesmo pela tela"… */
  teach: boolean;
  /** Nothing to do with the rental company or the system (code, recipes, homework…). */
  offTopic: boolean;
}

const NONE: HelpIntent = { where: false, teach: false, offTopic: false };

const SYSTEM = [
  "Você classifica UMA mensagem enviada ao assistente do sistema de gestão de uma locadora de veículos (Pista Livre). Responda só com JSON: {\"onde\": true|false, \"ensinar\": true|false, \"fora\": true|false}.",
  "onde = a pessoa quer saber de onde veio a informação, como o assistente sabe, ou onde ela mesma encontra/vê aquilo no sistema (qualquer forma de dizer: \"cadê isso?\", \"tirou de onde?\", \"isso tá em que tela?\", \"me mostra\", \"tem certeza? onde vejo?\").",
  "ensinar = a pessoa quer aprender a fazer algo pelo próprio sistema ou ser guiada na tela (\"me ensina\", \"como faço isso lá?\", \"quero cadastrar eu mesmo\").",
  "Pergunta comum por um dado (\"o fulano pagou?\", \"quem está atrasado?\") ou pedido para o assistente fazer algo é false nos dois — inclusive com \"me ajuda\" na frente: \"me ajude com isso: cria pra mim…\", \"me ajuda a achar quem deve\" são false/false (ele mesmo faz). ensinar só quando a pessoa quer fazer ELA mesma pelo sistema.",
  "fora = o pedido não tem relação com a locadora nem com o sistema: programação/código, receitas, dever de casa, conhecimento geral, piadas, traduções, textos pessoais ou de outro negócio. É false (dentro) tudo o que for da operação: clientes, veículos, locações, cobranças, finanças da empresa, contratos, parceiros, CRM, documentos, o próprio sistema e o assistente, e dúvidas de negócio ligadas a isso (juros de uma cobrança, multa de trânsito, cláusula de contrato, LGPD, contabilidade da empresa). Cumprimentos, agradecimentos e conversa curta = false.",
].join("\n");

/** Livrinho declining what isn't the company's (one at random). */
const OFF_TOPIC_REPLIES = [
  "Esse capítulo não está no meu livrinho 📕 Eu só ajudo com a Pista Livre: locações, clientes, cobranças, frota, contratos. Quer ver alguma coisa disso?",
  "Aí eu passo! Meu assunto é a Pista Livre: clientes, veículos, cobranças e contratos. Posso te ajudar com algo daqui?",
  "Isso foge do que eu sei fazer: sou o assistente da Pista Livre e fico só na operação da locadora. Quer que eu olhe algo do sistema?",
];

/** One of the refusals — never the same as the last answer. */
export function offTopicReply(previous: string | null = null): string {
  // `previous` may carry the "[Consultei: …]" note in front: compare by inclusion.
  const options = OFF_TOPIC_REPLIES.filter((reply) => !previous?.includes(reply));
  const pool = options.length ? options : OFF_TOPIC_REPLIES;
  return pool[Math.floor(Math.random() * pool.length)];
}

/** The classifier's JSON → the intent (anything odd = no help). */
export function parseHelpIntent(text: string): HelpIntent {
  try {
    // The first {...} of the text (with or without a ```json fence around it).
    const json = /\{[\s\S]*\}/.exec(text)?.[0] ?? "";
    const data = JSON.parse(json) as { onde?: unknown; ensinar?: unknown; fora?: unknown };
    return { where: data.onde === true, teach: data.ensinar === true, offTopic: data.fora === true };
  } catch {
    return NONE;
  }
}

/**
 * A tiny side call, in parallel with the answer: does the message ask where
 * the data is or to be guided? Understands any wording (a word list never
 * would). Best-effort: a failure just means no help card.
 */
export async function classifyHelpIntent(
  config: AiConfig,
  message: string,
  previousAnswer: string | null,
  onUsage: (usage: LlmResult["usage"]) => Promise<void>,
): Promise<HelpIntent> {
  try {
    const user = [
      previousAnswer ? `Resposta anterior do assistente (contexto): ${previousAnswer.slice(0, 600)}` : null,
      `Mensagem: ${message.slice(0, 600)}`,
    ]
      .filter(Boolean)
      .join("\n\n");
    const result = await createLlmClient(config).complete(SYSTEM, user);
    await onUsage(result.usage);
    return parseHelpIntent(result.text);
  } catch (error) {
    console.warn("[ai] help intent:", (error as Error).message);
    return NONE;
  }
}
