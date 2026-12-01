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
  /** Someone else of the group asked (null/absent = the person talking now). */
  requestedBy?: string | null;
}

/** Who outranks whom. Unknown roles rank lowest (never above anyone). */
const ROLE_RANK: Record<string, number> = { AGENT: 1, ADMIN: 2 };

/**
 * May this person approve (or refuse) an action someone else asked for? Only
 * in the same group, and at the same level or above ("o agente aprova o
 * pedido de outro agente; o admin aprova o de qualquer um"). The tool itself
 * is checked apart: both must hold it.
 */
export function mayDecideFor(
  approver: { id: string; role: string },
  requester: { id: string; role: string },
  sameConversation: boolean,
): boolean {
  if (approver.id === requester.id) return true;
  if (!sameConversation) return false;
  return (ROLE_RANK[approver.role] ?? 0) >= (ROLE_RANK[requester.role] ?? Number.POSITIVE_INFINITY);
}

/**
 * The group a WhatsApp message came from, as the pending actions keep it
 * (`wa:<clientId>:<chatId>`). Null for a private chat: there each one decides
 * only what they asked.
 */
/**
 * The group id inside a conversation key (`wa:<clientId>:<chatId>` → chatId).
 * Used to keep a group's answer about THAT group only: whatever the bot says
 * there, everyone in the group reads.
 */
export function chatIdOfConversationKey(key: string | null | undefined): string | null {
  const m = key ? /^wa:[^:]+:(.+)$/.exec(key) : null;
  return m ? m[1] : null;
}

/**
 * Which groups a "what was said in the group" read may cover, by who will READ
 * the answer: in a group, only that group (everyone there reads it); in the
 * person's private chat, the screens or the MCP, the person's groups; a
 * WhatsApp message whose chat is unknown, none (never assume it's private).
 */
export function groupReadScope(
  ctx: { surface?: "whatsapp"; conversationKey?: string; privateChat?: boolean },
  asked: string | undefined,
): { scope: "here"; group: string } | { scope: "mine"; group: string | undefined } | { scope: "denied" } {
  if (ctx.surface !== "whatsapp") return { scope: "mine", group: asked };
  const here = chatIdOfConversationKey(ctx.conversationKey);
  if (here) return { scope: "here", group: here };
  return ctx.privateChat === true ? { scope: "mine", group: asked } : { scope: "denied" };
}

export function conversationKeyOf(clientId: string | null, conversation: unknown): string | null {
  const c = conversation as { id?: unknown; group?: unknown } | null;
  if (!clientId || !c || c.group !== true || typeof c.id !== "string" || !c.id.trim()) return null;
  return `wa:${clientId}:${c.id.trim().slice(0, 120)}`;
}

const hhmm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** The rules of the channel (variable context, after the cache mark). */
export function whatsappRules(name: string): string {
  return [
    `CANAL: WhatsApp (grupo da equipe ou conversa privada), falando com ${name}. O histórico traz as mensagens do grupo como "[hora] Nome: texto"; responda só ao pedido de agora, que é de ${name} (no grupo, outras pessoas podem ter falado antes).`,
    "FORMATO: curto, como numa conversa de WhatsApp. Sem tabelas e sem títulos; listas curtas com •. Negrito com *assim*. Dado para copiar (e-mail, PIX, CNPJ, link, código) em linha própria, sozinho.",
    "Não há tela nem botões aqui: não diga \"clique\", \"veja na tela\" nem \"Preencher na tela\". Para algo que só se faz no sistema, diga onde (ex.: Locações › LOC-…).",
    "ESCRITAS: as ferramentas que gravam não gravam na hora; criam uma ação que a pessoa aprova AQUI, conversando. Mostre o resumo do que será feito e pergunte se pode fazer. Nunca diga que já foi feito antes de confirmar.",
    "Se o pedido tiver duas leituras claras (ex.: \"mandar email pista livre\" = qual é o e-mail OU enviar um e-mail), pergunte em uma frase curta qual das duas.",
    "OPÇÕES: quando usar oferecer_opcoes, elas aparecem numeradas logo abaixo da sua resposta, com a pergunta. Então não repita a pergunta nem liste as opções no seu texto: no máximo uma frase curta antes (ex.: \"Não achei esse nome exatamente.\").",
    "No grupo, todos leem a sua resposta: nunca cite outros grupos (nem o nome) nem o que se disse neles.",
    "Quando não encontrar o que foi pedido sobre uma pessoa (mensagens, áudios, dados), diga que não encontrou e, no máximo, ofereça tentar outra grafia do nome. Nunca sugira outra pessoa no lugar: isso soa como apontar alguém.",
    "Registro em montagem (a conversa começou com \"inicia o registro…\" e vieram arquivos): \"vincula\", \"esse é o comprovante\", \"e esse km\" juntam a ESSE registro novo. Não busque nem ofereça registros antigos para vincular, a não ser que a pessoa cite um (data, código).",
    "Diga sempre \"veículo\", nunca \"moto\".",
    AUDIO_RULE,
    STALE_DIAGNOSIS_RULE,
  ].join("\n");
}

/**
 * A voice note the bridge could not transcribe arrives as "[áudio de N s — não
 * consegui transcrever…]". With that in front of it, the model once answered
 * with the transcript of ANOTHER audio from the history (yesterday's, same
 * chat) as if it were this one (24/11).
 */
const AUDIO_RULE =
  "ÁUDIOS: \"(áudio) …\" é um áudio já transcrito (pode ter erros); \"[áudio … não consegui transcrever…]\" é um áudio SEM texto. Cada áudio é uma mensagem diferente: nunca use a transcrição de um áudio para responder sobre outro. Se o áudio de que a pessoa fala está sem texto, diga que não conseguiu ouvir ESSE áudio e peça para responder a ele de novo ou escrever, sem oferecer nem citar a transcrição de outros áudios. A mensagem ATUAL que começa com \"(áudio)\" FOI ouvida: responda ao que ela diz. \"O que eu disse nesse áudio?\" = repita a transcrição dela. Nunca diga que não recebeu ou não ouviu um áudio que chegou como \"(áudio) …\".";

/**
 * The private chat carries the bot's own past replies. After one failed group
 * read (WhatsApp rate limit, 27/11) the bot said "the bridge is broken, I can't
 * hear audios" and kept repeating it for days, even answering transcribed
 * audios with "I can't hear audios" (27–30/11).
 */
const STALE_DIAGNOSIS_RULE =
  "SUAS RESPOSTAS ANTERIORES podem estar erradas: não repita avisos antigos de erro, falha da ponte ou de áudio. Só fale de erro quando uma ferramenta falhar NESTA resposta, e diga só o que falhou. Falha ao ler mensagens do grupo (conversa_do_grupo) não afeta esta conversa: os áudios e mensagens continuam chegando, já transcritos.";

/**
 * The message the person replied to (`quoted` from the bridge; a voice note
 * comes already transcribed). Short asks — "esse", "agora esse", "transcreve",
 * "o que diz?" — are about IT: with "agora esse" the model once picked the
 * newest audio of the history instead (24/11).
 */
export function quotedMessageContext(who: string, text: string): string {
  return [
    `A PESSOA MARCOU ESTA MENSAGEM AO PERGUNTAR (de ${who}; "(áudio)" = áudio já transcrito, pode ter erros):`,
    `"${text.trim().slice(0, 4000)}"`,
    'Pedidos curtos ou que apontam ("esse", "agora esse", "e esse?", "isso", "transcreve", "o que diz?", "resume") são sobre ESTA mensagem marcada, nunca sobre a última do histórico nem sobre outro áudio. Para transcrever, repita o texto dela.',
    'Se a pessoa PERGUNTA sobre ela ("o que ele/ela disse?", "o que a Fulana disse?", "resume isso"): responda com base nela, sem procurar outras mensagens; se o nome perguntado não bater com o autor, responda sobre a mensagem marcada mesmo assim e diga de quem ela é.',
    'Se a pessoa PEDE algo (registrar manutenção, lançar despesa, conciliar…): os dados da mensagem marcada fazem parte do pedido — valor, data, quem recebeu ou pagou, placa. Ex.: marcou o aviso "Transação enviada … pix de R$ 43,00" e escreveu "manutenção da TUE9H03, troca de óleo" = custo R$ 43,00, pago por pix nessa data. Use esses dados na prévia; nunca diga que um dado "não foi informado" se ele está na mensagem marcada.',
  ].join("\n");
}

/**
 * The person's actions waiting for a "sim", with how to decide them. Empty when
 * there are none (then the confirm/cancel tools aren't offered either).
 */
export interface PendingContextOptions {
  /**
   * May this message decide? False for a group message that only continues the
   * conversation (no trigger, no reply to the bot): then the bot says how to
   * approve instead of approving.
   */
  canDecide?: boolean;
  /** The acao_id of the proposal this message replies to, when it does. */
  repliedTo?: string[];
}

export function pendingActionsContext(pending: PendingForPrompt[], opts: PendingContextOptions = {}): string {
  if (pending.length === 0) return "";
  const { canDecide = true, repliedTo = [] } = opts;
  const lines = pending.map(
    (p) =>
      `• acao_id ${p.id}: ${p.summary} (pedida ${p.requestedBy ? `por ${p.requestedBy} ` : ""}às ${hhmm.format(p.createdAt)}, vale até ${hhmm.format(p.expiresAt)})` +
      (repliedTo.includes(p.id) ? " ← a mensagem de agora responde a esta proposta" : ""),
  );
  const others = pending.some((p) => p.requestedBy);
  const head = others
    ? "AÇÕES AGUARDANDO APROVAÇÃO NESTE GRUPO (quem fala agora pode decidir no lugar de quem pediu):"
    : "AÇÕES AGUARDANDO A APROVAÇÃO DESTA PESSOA (pedidas por ela aqui no WhatsApp):";
  if (!canDecide) {
    return [
      head,
      ...lines,
      "ESTA MENSAGEM NÃO PODE APROVAR NEM RECUSAR (no grupo, só vale respondendo à mensagem da proposta ou começando com o nome do bot). Nada foi feito por causa dela. Se ela parece aprovar ou recusar, responda só isto, em uma frase: para confirmar no grupo, é só responder à minha mensagem com a proposta (ou começar com \"livrinho\"). Não diga que entendeu como aprovação.",
    ].join("\n");
  }
  return [
    head,
    ...lines,
    ...(others ? ['Ao concluir a de outra pessoa, diga quem pediu e quem aprovou (ex.: "Feito. Pedido por Fulano, aprovado por Beltrano.").'] : []),
    `Se a mensagem de agora APROVA claramente uma delas ("sim", "pode", "manda", "faz", "confirmo", "manda bala", "bora"…), chame ${CONFIRM_PENDING_TOOL} com o acao_id e conte o resultado.`,
    `Se recusa ("não", "deixa", "cancela", "deixa pra lá"), chame ${CANCEL_PENDING_TOOL} ANTES de responder — só dizer "não salvei" deixa a ação aberta para outra pessoa aprovar. Se pede para mudar algo (mesmo que venha só o dado, como "100 reais" ou "dia 20" respondendo à prévia), chame ${CANCEL_PENDING_TOOL} e, NA MESMA resposta, chame de novo a ferramenta com a mudança e mostre a prévia nova — não pare entre as duas para questionar. Não anuncie o cancelamento: diga só o que mudou. "Espera" sozinho não decide nada.`,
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
        "Executa uma ação da lista de ações aguardando aprovação que a mensagem atual acabou de aprovar (pedida por esta pessoa ou, no grupo, por alguém que ela pode substituir). Só para um acao_id da lista.",
      inputSchema: input,
    },
    {
      name: CANCEL_PENDING_TOOL,
      description:
        "Descarta uma ação que a mensagem atual recusou (ou quer mudar). Obrigatório em toda recusa: sem isso a ação continua aberta. Só para um acao_id da lista.",
      inputSchema: input,
    },
  ];
}

/** The acao_id the model passed, if it is one of the person's pending ones. */
export function pendingIdFrom(input: unknown, pending: { id: string }[]): string | null {
  const id = (input as { acao_id?: unknown } | null)?.acao_id;
  return typeof id === "string" && pending.some((p) => p.id === id) ? id : null;
}

export interface DecidedForPrompt {
  summary: string;
  /** DONE | FAILED | CANCELLED */
  status: string;
  decidedAt: Date;
  requestedBy: string | null;
  decidedBy: string | null;
  error?: string | null;
}

const DECIDED_LABEL: Record<string, string> = { DONE: "FEITA", FAILED: "FALHOU", CANCELLED: "CANCELADA" };

/**
 * What was decided lately in this conversation, straight from the system: the
 * model trusts it over its own history (it once "corrected" an answer saying a
 * note approved by a colleague had not been saved, when it had).
 */
export function decidedActionsContext(rows: DecidedForPrompt[]): string {
  if (rows.length === 0) return "";
  const lines = rows.map((r) => {
    const who = [r.requestedBy && `pedida por ${r.requestedBy}`, r.decidedBy && `decidida por ${r.decidedBy}`]
      .filter(Boolean)
      .join(", ");
    const why = r.status === "FAILED" && r.error ? ` (${r.error})` : "";
    return `• ${r.summary} — ${DECIDED_LABEL[r.status] ?? r.status}${why} às ${hhmm.format(r.decidedAt)}${who ? ` (${who})` : ""}`;
  });
  return [
    "AÇÕES JÁ DECIDIDAS NESTA CONVERSA (fato do sistema; vale mais que o histórico, não as corrija nem as refaça):",
    ...lines,
  ].join("\n");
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

/**
 * A system notice quoted or pasted in the conversation ("🔔 Reembolso pedido"
 * with its link `…/gestao/reembolsos?pedido=<id>`): tells the model which
 * request "esse" is, so "cria a manutenção a partir desse" works by replying.
 */
export function noticeRefsContext(texts: (string | null | undefined)[]): string {
  const ids = new Set<string>();
  for (const text of texts) {
    for (const m of (text ?? "").matchAll(/reembolsos\?pedido=([A-Za-z0-9_-]{8,60})/g)) ids.add(m[1]);
  }
  if (!ids.size) return "";
  return `AVISO DE REEMBOLSO NA CONVERSA: o pedido citado é reembolso_id ${[...ids].join(", ")}. Para "esse/desse pedido": ver_reembolso e anexos_do_reembolso (você VÊ os recibos e a foto do hodômetro, não peça para reenviar), depois aprovar_reembolso com a manutenção existente, uma nova a partir dos anexos, ou não é manutenção. Se pedirem para pôr um arquivo no pedido (o recibo que o cliente mandou por fora): anexar_ao_reembolso com o anexo_id do arquivo da conversa.`;
}
