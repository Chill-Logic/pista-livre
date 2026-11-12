import { z } from "zod";
import { AI_GAP_REASONS } from "@/core/ai-tools/ai-tool.entity";
import { type AiTool, parse } from "../shared";

export const GUIDE_TOOL = "guiar_na_tela";
const GUIDE_KINDS = ["mostrar_origem", "ensinar_preencher"] as const;
const guide = z.object({ ajuda: z.enum(GUIDE_KINDS) });

/** What the person asked for in this answer (the chat reads the call). */
export function guideRequested(calls: { tool: string; input: unknown }[]) {
  const asked = calls
    .filter((c) => c.tool === GUIDE_TOOL)
    .map((c) => guide.safeParse(c.input))
    .flatMap((r) => (r.success ? [r.data.ajuda] : []));
  return { sources: asked.includes("mostrar_origem"), fill: asked.includes("ensinar_preencher") };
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
    name: GUIDE_TOOL,
    title: "Mostrar na tela",
    description:
      "Só quando a pessoa PEDE ajuda para achar ou fazer algo no sistema: \"como você sabe disso?\", \"onde acho essa informação?\", \"me mostra na tela\" → ajuda=mostrar_origem (a tela oferece levá-la até onde está cada dado que você consultou NESTA resposta: se o dado veio de uma resposta anterior, consulte de novo). \"me ensina a cadastrar\", \"como faço pelo sistema?\", \"quero preencher eu mesmo\" → ajuda=ensinar_preencher (a proposta de cadastro desta resposta ganha o \"Preencher na tela\", que mostra campo por campo). Pergunta comum por informação ou pedido para cadastrar NÃO precisa: responda normalmente.",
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
