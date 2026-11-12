import { z } from "zod";
import { ValidationError } from "@/core/shared/errors";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, parse } from "../shared";
import { documentLink } from "./company";
import { contractHtmlToText } from "./contract-text";

const CONTRACT_STATUS: Record<string, string> = {
  DRAFT: "gerado, ainda não enviado para assinatura",
  SENT: "enviado para assinatura",
  SIGNED: "assinado",
  VOID: "anulado",
};
const SIGNATURE_STATUS: Record<string, string> = {
  DRAFT: "pedido de assinatura em preparação (nada enviado)",
  SENT: "aguardando as assinaturas",
  SIGNED: "assinado por todos",
  REFUSED: "recusado por um signatário",
  CANCELED: "cancelado ou vencido",
};

const input = z.object({
  locacao: z.string().trim().min(1).max(60),
  contrato_id: z.string().trim().max(60).optional(),
});

/** The text of the contract that was really generated (the frozen snapshot that became the PDF). */
export const CONTRACT_TOOLS: AiTool[] = [
  {
    name: "ler_contrato",
    title: "Ler o contrato gerado",
    description:
      "Lê o TEXTO do contrato já gerado de uma locação (o que virou PDF e foi ou vai para assinatura), como ficou congelado — inclusive cláusulas ajustadas à mão. Cada contrato da lista traz `pdf`: o link para abrir ou baixar o PDF no sistema (mande quando a pessoa pedir o contrato). Use para 'quais os termos do contrato', 'o que diz a cláusula X', 'qual valor está no contrato'. Diferente de ver_locacao (o cadastro da locação, que pode ter mudado depois) e de abrir_rascunho_contrato (um texto novo, ainda não gerado). Sem contrato_id, lê o mais recente; a lista mostra os outros.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        locacao: { type: "string", description: "Id ou código (LOC-…) da locação" },
        contrato_id: { type: "string", description: "Um contrato específico da lista (opcional)" },
      },
      required: ["locacao"],
    },
    async run(raw) {
      const { locacao, contrato_id } = parse(input, raw);
      const rental = await prisma.rental.findFirst({
        where: { OR: [{ id: locacao }, { code: locacao.toUpperCase() }] },
        select: { id: true, code: true },
      });
      if (!rental) throw new ValidationError("Locação não encontrada.");
      const contracts = await prisma.contract.findMany({
        where: { rentalId: rental.id },
        orderBy: { createdAt: "desc" },
        include: { template: { select: { name: true } } },
      });
      if (contracts.length === 0) {
        return {
          locacao: rental.code,
          contratos: [],
          aviso: "Esta locação ainda não tem contrato gerado. Para montar um, use abrir_rascunho_contrato.",
        };
      }
      const chosen = contrato_id ? contracts.find((c) => c.id === contrato_id) : contracts[0];
      if (!chosen) throw new ValidationError("Contrato não encontrado nesta locação.");
      const signatures = await prisma.signatureRequest.findMany({
        where: { documentId: { in: contracts.map((c) => c.documentId).filter((id): id is string => Boolean(id)) } },
        orderBy: { createdAt: "desc" },
        select: { documentId: true, status: true },
      });
      const signatureOf = (documentId: string | null) =>
        documentId ? signatures.find((s) => s.documentId === documentId) : undefined;
      const day = (d: Date) => d.toISOString().slice(0, 10);
      return {
        locacao: rental.code,
        contratos: contracts.map((c) => ({
          id: c.id,
          gerado_em: day(c.createdAt),
          modelo: c.template?.name ?? null,
          situacao: CONTRACT_STATUS[c.status] ?? c.status,
          assinatura: signatureOf(c.documentId)
            ? (SIGNATURE_STATUS[signatureOf(c.documentId)!.status] ?? signatureOf(c.documentId)!.status)
            : "sem pedido de assinatura",
          assinado_em: c.signedAt ? day(c.signedAt) : null,
          // The PDF, to open or download in the system (logged in).
          pdf: c.documentId ? documentLink(c.documentId) : null,
        })),
        contrato_lido: chosen.id,
        texto: contractHtmlToText(chosen.renderedHtml),
        observacao:
          "Este é o texto congelado no PDF. Se os dados da locação mudaram depois, o contrato não muda: para isso é preciso gerar um novo.",
      };
    },
  },
];
