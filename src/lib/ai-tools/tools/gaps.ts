import { z } from "zod";
import { AI_GAP_REASONS } from "@/core/ai-tools/ai-tool.entity";
import { type AiTool, parse } from "../shared";

export const GUIDE_TOOL = "guiar_na_tela";
const GUIDE_KINDS = ["mostrar_origem", "ensinar_preencher"] as const;
const guide = z.object({ ajuda: z.enum(GUIDE_KINDS) });

/**
 * "como você sabe?", "de onde tirou isso?", "onde acho isso?", "me mostra":
 * the person asked where the data is — the card shows even if the AI forgot
 * to call guiar_na_tela.
 */
const ASKS_WHERE =
  /(como (voce|vc|tu) (sabe|soube|descobriu)|de onde (voce |vc )?(tirou|veio|vem|saiu)|onde (eu |que eu )?(acho|acha|encontro|vejo|fica|esta|consulto)|me mostr[ae]|mostra (pra|para) mim|qual (e |eh )?a fonte)/i;

export function asksWhere(message: string): boolean {
  // Accents off: "você"/"voce", "está"/"esta".
  return ASKS_WHERE.test(message.normalize("NFD").replace(/\p{M}/gu, ""));
}

/** What the person asked for in this answer (the chat reads the call). */
export function guideRequested(calls: { tool: string; input: unknown }[]) {
  const asked = calls
    .filter((c) => c.tool === GUIDE_TOOL)
    .map((c) => guide.safeParse(c.input))
    .flatMap((r) => (r.success ? [r.data.ajuda] : []));
  return { sources: asked.includes("mostrar_origem"), fill: asked.includes("ensinar_preencher") };
}

export const CHOICES_TOOL = "oferecer_opcoes";
const choices = z.object({
  pergunta: z.string().trim().min(1).max(200),
  opcoes: z.array(z.string().trim().min(1).max(120)).min(2).max(6),
});

/** The options the AI offered in this answer (the last call wins). */
export function choicesOffered(calls: { tool: string; input: unknown }[]) {
  const last = [...calls].reverse().find((c) => c.tool === CHOICES_TOOL);
  const parsed = last ? choices.safeParse(last.input) : null;
  return parsed?.success ? { question: parsed.data.pergunta, options: parsed.data.opcoes } : null;
}

const gap = z.object({
  pergunta: z.string().trim().min(1).max(2000),
  motivo: z.enum(AI_GAP_REASONS),
  detalhe: z.string().trim().max(2000).optional(),
});

/**
 * What people asked and no tool could answer: the AI reports it, and the
 * admin reads it in Auditoria › Lacunas to know what to build or grant.
 * Everyone has it; it only writes to the audit (the runner records the input).
 */
export const GAP_TOOLS: AiTool[] = [
  {
    name: CHOICES_TOOL,
    title: "Oferecer opções",
    description:
      "Quando o pedido não está claro ou a busca trouxe nomes parecidos (\"Will\" pode ser Willamys ou William; \"o veículo vermelho\" pode ser dois): em vez de escolher, ofereça as interpretações mais prováveis como botões. Cada opção é o texto que a pessoa mandaria ao clicar (curto e específico: \"Willamys Tavares (LOC-SKU3E1BK)\"); inclua \"Nenhum desses\" quando fizer sentido. A pergunta vai no cartão: na resposta escreva no máximo uma frase de contexto (\"Achei dois nomes parecidos.\"), sem repetir a pergunta nem as opções.",
    kind: "read",
    channels: ["chat"],
    alwaysOn: true,
    inputSchema: {
      type: "object",
      properties: {
        pergunta: { type: "string", description: "A pergunta curta (\"Qual cliente você quis dizer?\")" },
        opcoes: { type: "array", items: { type: "string" }, description: "De 2 a 6 opções" },
      },
      required: ["pergunta", "opcoes"],
    },
    async run(input) {
      parse(choices, input);
      return { ok: true, observacao: "A tela mostra as opções como botões; espere a pessoa escolher." };
    },
  },
  {
    name: GUIDE_TOOL,
    title: "Mostrar na tela",
    description:
      "Só quando a pessoa PEDE ajuda para achar ou fazer algo no sistema: \"como você sabe disso?\", \"onde acho essa informação?\", \"me mostra na tela\" → ajuda=mostrar_origem (a tela oferece levá-la até onde está cada dado que você consultou — nesta resposta ou, se não consultou nada agora, na anterior). \"me ensina a cadastrar\", \"como faço pelo sistema?\", \"quero preencher eu mesmo\" → ajuda=ensinar_preencher (a proposta de cadastro desta resposta ganha o \"Preencher na tela\", que mostra campo por campo). Pergunta comum por informação ou pedido para cadastrar NÃO precisa: responda normalmente.",
    kind: "read",
    channels: ["chat"],
    alwaysOn: true,
    inputSchema: {
      type: "object",
      properties: {
        ajuda: { type: "string", enum: [...GUIDE_KINDS], description: "O que a pessoa pediu" },
      },
      required: ["ajuda"],
    },
    async run(input) {
      parse(guide, input);
      return { ok: true, observacao: "A tela vai oferecer isso à pessoa junto da sua resposta." };
    },
  },
  {
    name: "registrar_pergunta_sem_resposta",
    title: "Registrar pergunta sem resposta",
    description:
      "Se nenhuma das suas ferramentas responde ao que a pessoa pediu, chame esta ANTES de responder, com a pergunta dela e o motivo: sem_ferramenta (não existe ferramenta para isso), sem_permissao (existe, mas a pessoa não tem acesso) ou dado_insuficiente (a ferramenta existe, mas o dado não está no sistema). Só registra para o administrador melhorar o sistema; não muda nada.",
    kind: "read",
    channels: ["chat", "mcp"],
    alwaysOn: true,
    auditMethod: "gap.report",
    inputSchema: {
      type: "object",
      properties: {
        pergunta: { type: "string", description: "O que a pessoa pediu, nas palavras dela" },
        motivo: { type: "string", enum: [...AI_GAP_REASONS], description: "Por que não deu para responder" },
        detalhe: { type: "string", description: "O que faltaria (ferramenta, dado ou permissão), se souber" },
      },
      required: ["pergunta", "motivo"],
    },
    async run(input) {
      parse(gap, input);
      return { registrado: true };
    },
  },
];
