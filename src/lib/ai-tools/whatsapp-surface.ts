/**
 * The chat when it comes from the WhatsApp bot (`surface: "whatsapp"`): there
 * is no screen and no buttons. Writes are approved by talking ("sim", "manda
 * bala", "pode") — the model reads the intent, but only the backend decides:
 * it can confirm only an action this same person asked for through the bot,
 * still pending and unexpired (`confirmAction` checks all of it again).
 * Pure helpers, so the wording and the guards are tested without a database.
 */

export const CONFIRM_PENDING_TOOL = "confirmar_acao_pendente";
export const CANCEL_PENDING_TOOL = "cancelar_acao_pendente";

export interface PendingForPrompt {
  id: string;
  summary: string;
  expiresAt: Date;
  createdAt: Date;
}

const hhmm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** The rules of the channel (variable context, after the cache mark). */
export function whatsappRules(name: string): string {
  return [
    `CANAL: WhatsApp (grupo da equipe ou conversa privada), falando com ${name}. O histórico traz as mensagens do grupo como "[hora] Nome: texto"; responda só ao pedido de agora.`,
    "FORMATO: curto, como numa conversa de WhatsApp. Sem tabelas e sem títulos; listas curtas com •. Negrito com *assim*. Dado para copiar (e-mail, PIX, CNPJ, link, código) em linha própria, sozinho.",
    "Não há tela nem botões aqui: não diga \"clique\", \"veja na tela\" nem \"Preencher na tela\". Para algo que só se faz no sistema, diga onde (ex.: Locações › LOC-…).",
    "ESCRITAS: as ferramentas que gravam não gravam na hora; criam uma ação que a pessoa aprova AQUI, conversando. Mostre o resumo do que será feito e pergunte se pode fazer. Nunca diga que já foi feito antes de confirmar.",
    "Se o pedido tiver duas leituras claras (ex.: \"mandar email pista livre\" = qual é o e-mail OU enviar um e-mail), pergunte em uma frase curta qual das duas.",
    "OPÇÕES: quando usar oferecer_opcoes, elas aparecem numeradas logo abaixo da sua resposta, com a pergunta. Então não repita a pergunta nem liste as opções no seu texto: no máximo uma frase curta antes (ex.: \"Não achei esse nome exatamente.\").",
    "Diga sempre \"veículo\", nunca \"moto\".",
  ].join("\n");
}

/**
 * The person's actions waiting for a "sim", with how to decide them. Empty when
 * there are none (then the confirm/cancel tools aren't offered either).
 */
export function pendingActionsContext(pending: PendingForPrompt[]): string {
  if (pending.length === 0) return "";
  const lines = pending.map(
    (p) => `• acao_id ${p.id}: ${p.summary} (pedida às ${hhmm.format(p.createdAt)}, vale até ${hhmm.format(p.expiresAt)})`,
  );
  return [
    "AÇÕES AGUARDANDO A APROVAÇÃO DESTA PESSOA (pedidas por ela aqui no WhatsApp):",
    ...lines,
    `Se a mensagem de agora APROVA claramente uma delas ("sim", "pode", "manda", "faz", "confirmo", "manda bala", "bora"…), chame ${CONFIRM_PENDING_TOOL} com o acao_id e conte o resultado.`,
    `Se recusa ("não", "deixa", "cancela", "espera"), chame ${CANCEL_PENDING_TOOL}. Se pede para mudar algo, cancele e proponha de novo com a mudança.`,
    "Se houver mais de uma e não der para saber qual, pergunte. Se a mensagem fala de outra coisa, não decida nada: responda ao que foi pedido.",
  ].join("\n");
}

/** The two tools, only offered while the person has something pending. */
export function pendingActionTools() {
  const input = {
    type: "object" as const,
    properties: { acao_id: { type: "string", description: "O acao_id da lista de ações aguardando aprovação." } },
    required: ["acao_id"],
  };
  return [
    {
      name: CONFIRM_PENDING_TOOL,
      description:
        "Executa uma ação que ESTA pessoa pediu aqui e acabou de aprovar na mensagem atual. Só para um acao_id da lista de ações aguardando aprovação.",
      inputSchema: input,
    },
    {
      name: CANCEL_PENDING_TOOL,
      description: "Descarta uma ação que esta pessoa recusou (ou quer mudar). Só para um acao_id da lista.",
      inputSchema: input,
    },
  ];
}

/** The acao_id the model passed, if it is one of the person's pending ones. */
export function pendingIdFrom(input: unknown, pending: { id: string }[]): string | null {
  const id = (input as { acao_id?: unknown } | null)?.acao_id;
  return typeof id === "string" && pending.some((p) => p.id === id) ? id : null;
}

export interface ChatChoices {
  question?: string;
  options: string[];
}

/**
 * Buttons don't exist on WhatsApp: the options go in the text, numbered. The
 * model tends to ask the same question in its own words right before (the rule
 * alone didn't stop it): a reply that already asks something gives way to the
 * options' question, so it is asked once.
 */
export function choicesAsText(reply: string, choices: ChatChoices | null | undefined): string {
  if (!choices?.options?.length) return reply;
  const lead = reply.trim();
  const question = choices.question?.trim();
  const keepLead = lead && !(question && lead.includes("?")) && lead !== question;
  const list = choices.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
  return [keepLead ? lead : "", question, list, "Responda com o número ou o nome."].filter(Boolean).join("\n\n");
}
