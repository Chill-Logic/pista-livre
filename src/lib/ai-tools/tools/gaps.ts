import { z } from "zod";
import { AI_GAP_REASONS } from "@/core/ai-tools/ai-tool.entity";
import { type AiTool, parse } from "../shared";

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
