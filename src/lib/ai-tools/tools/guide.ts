import { z } from "zod";
import { env } from "@/infra/config/env";
import { SYSTEM_GUIDE, findGuideSections, renderGuide } from "../system-guide";
import { type AiTool, parse } from "../shared";

const input = z.object({
  assunto: z.string().trim().max(200).optional(),
  secao: z.string().trim().max(60).optional(),
});

const urls = () => ({
  gestao: env.SPA_GESTAO_URL.replace(/\/$/, ""),
  cliente: env.SPA_CLIENTE_URL.replace(/\/$/, ""),
});

/** The system's manual: how to do things, where they are, which link to send. Everyone has it. */
export const GUIDE_TOOLS: AiTool[] = [
  {
    name: "como_usar_o_sistema",
    title: "Consultar o manual do sistema",
    description:
      "O manual da plataforma: como fazer algo, onde fica cada coisa e quais links mandar (\"qual o link que o cliente preenche?\", \"como gero o contrato?\", \"onde dou baixa num pix?\", \"como habilito a cobrança automática?\"). Passe o assunto em poucas palavras; sem resultado, ela devolve o índice — escolha a seção e chame de novo com `secao`. Consulte ANTES de dizer que não sabe ou de registrar pergunta sem resposta. Responda com o caminho de menu e o link exatos do manual.",
    kind: "read",
    channels: ["chat", "mcp"],
    alwaysOn: true,
    inputSchema: {
      type: "object",
      properties: {
        assunto: { type: "string", description: "O que a pessoa quer fazer ou achar, em poucas palavras" },
        secao: { type: "string", description: "Id de uma seção do índice (quando já souber qual)" },
      },
    },
    async run(raw) {
      const { assunto, secao } = parse(input, raw);
      const picked = secao
        ? SYSTEM_GUIDE.filter((s) => s.id === secao)
        : findGuideSections(assunto ?? "");
      if (picked.length) {
        return { secoes: picked.map((s) => ({ id: s.id, titulo: s.title, como_fazer: renderGuide(s, urls()) })) };
      }
      return {
        secoes: [],
        indice: SYSTEM_GUIDE.map((s) => ({ id: s.id, titulo: s.title })),
        observacao: "Nada bateu com o assunto: escolha a seção do índice que responde e chame de novo com `secao`.",
      };
    },
  },
];
