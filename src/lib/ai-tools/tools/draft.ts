import { z } from "zod";
import type { AiToolContext } from "@/core/ai-tools/ai-tool.entity";
import type { ContractDraft } from "@/core/contract-drafts/contract-draft.entity";
import { ValidationError } from "@/core/shared/errors";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, parse } from "../shared";

const draftRef = { rascunho_id: z.string().trim().min(1).max(60).optional() };
const readDraft = z.object(draftRef);
const replaceSnippet = z.object({ ...draftRef, trecho_atual: z.string().min(1), novo_trecho: z.string() });
const insertSnippet = z.object({ ...draftRef, depois_de: z.string().min(1), novo_trecho: z.string().min(1) });
const removeSnippet = z.object({ ...draftRef, trecho: z.string().min(1) });
const rewrite = z.object({ ...draftRef, html: z.string().min(1) });
const openDraft = z.object({
  locacao: z.string().trim().min(1).max(60),
  modelo: z.string().trim().max(120).optional(),
});

const DRAFT_ID_PROP = {
  rascunho_id: {
    type: "string",
    description:
      "Id do rascunho (de abrir_rascunho_contrato). Omita só quando o documento já está aberto no editor desta conversa.",
  },
};

/** Exact, single occurrence: an ambiguous edit is refused, not guessed. */
function locate(html: string, snippet: string): number {
  const at = html.indexOf(snippet);
  if (at < 0) {
    throw new ValidationError(
      "Trecho não encontrado no documento. Leia o documento de novo (ler_documento) e copie o trecho exatamente.",
    );
  }
  if (html.indexOf(snippet, at + 1) >= 0) {
    throw new ValidationError("O trecho aparece mais de uma vez. Use um trecho maior, que seja único.");
  }
  return at;
}

/** Where a person sees (and generates) the draft in the management app. */
export function contractDraftLink(
  draft: Pick<ContractDraft, "rentalId" | "templateId" | "partnerContractId"> & { partnerInstrumentId?: string | null },
  partnerContractId?: string,
): string {
  const base = env.SPA_GESTAO_URL.replace(/\/$/, "");
  if (draft.partnerContractId) return `${base}/gestao/parceiros/contratos/${draft.partnerContractId}`;
  // Another document of a partner contract: the contract's screen, on that document's tab.
  if (draft.partnerInstrumentId) {
    return partnerContractId
      ? `${base}/gestao/parceiros/contratos/${partnerContractId}/documento?aba=termo-de-aporte`
      : `${base}/gestao/parceiros`;
  }
  return `${base}/gestao/locacoes/${draft.rentalId}/contrato/novo?modelo=${encodeURIComponent(draft.templateId ?? "")}`;
}

const savedDraft = (draft: ContractDraft) => ({
  ok: true,
  rascunho_id: draft.id,
  versao: draft.version,
  link: contractDraftLink(draft),
});

/**
 * Applies an edit: to the document open in this chat's editor (it goes back
 * to the screen), or to a contract draft saved on the server (MCP, or a chat
 * without the editor) — saved at once; whoever has it open sees it change.
 */
async function applyEdit(
  ctx: AiToolContext,
  draftId: string | undefined,
  transform: (html: string) => string,
): Promise<unknown> {
  if (ctx.document && !draftId) {
    ctx.document.html = transform(ctx.document.html);
    return { ok: true };
  }
  if (ctx.document && draftId && ctx.document.draftId === draftId) {
    ctx.document.html = transform(ctx.document.html);
    return { ok: true };
  }
  if (!draftId) {
    throw new ValidationError(
      "Não há documento aberto nesta conversa. Abra o rascunho com abrir_rascunho_contrato e passe o rascunho_id.",
    );
  }
  const draft = await container.contractDrafts.edit(draftId, transform, { via: ctx.channel, userId: ctx.userId });
  return savedDraft(draft);
}

/**
 * The document being edited: the one open in the editor (chat) or a contract
 * draft saved on the server (abrir_rascunho_contrato). Edits never generate
 * the contract — the PDF and the signature request stay human actions.
 */
export const DRAFT_TOOLS: AiTool[] = [
  {
    name: "abrir_rascunho_contrato",
    title: "Abrir o rascunho do contrato",
    description:
      "Abre (ou cria a partir do modelo) o rascunho do contrato de uma locação, guardado no sistema, e devolve o texto, o rascunho_id e o link para a pessoa ver no editor. Use para ajustar um contrato fora do editor. Se a locação tiver mais de um modelo ativo e o modelo não for dito, a ferramenta lista os modelos: pergunte qual. Gerar o PDF e mandar para assinatura são ações da pessoa no sistema.",
    kind: "draft",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        locacao: { type: "string", description: "Id ou código (LOC-…) da locação" },
        modelo: { type: "string", description: "Id ou nome do modelo de contrato (opcional quando há um só ativo)" },
      },
      required: ["locacao"],
    },
    async run(input, ctx) {
      const { locacao, modelo } = parse(openDraft, input);
      const rental = await prisma.rental.findFirst({
        where: { OR: [{ id: locacao }, { code: locacao.toUpperCase() }] },
        select: { id: true, code: true },
      });
      if (!rental) throw new ValidationError("Locação não encontrada.");
      const templates = await prisma.contractTemplate.findMany({
        where: { active: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      });
      if (templates.length === 0) throw new ValidationError("Não há modelo de contrato ativo cadastrado.");
      const wanted = modelo?.toLowerCase();
      const template = wanted
        ? templates.find((t) => t.id === modelo || t.name.toLowerCase() === wanted) ??
          templates.find((t) => t.name.toLowerCase().includes(wanted))
        : templates.length === 1
          ? templates[0]
          : undefined;
      if (!template) {
        return {
          escolha_o_modelo: true,
          modelos: templates.map((t) => ({ id: t.id, nome: t.name })),
          instrucao: "Pergunte à pessoa qual modelo usar e chame de novo com `modelo`.",
        };
      }
      const draft = await container.contractDrafts.open(rental.id, template.id, {
        via: ctx.channel,
        userId: ctx.userId,
      });
      return {
        rascunho_id: draft.id,
        versao: draft.version,
        locacao: rental.code,
        modelo: template.name,
        html: draft.html,
        link: contractDraftLink(draft),
        instrucao:
          "Edite com substituir_trecho/inserir_trecho/remover_trecho passando o rascunho_id. Cada edição é salva na hora; a pessoa vê pelo link. Gerar o PDF e mandar para assinatura ela faz no sistema.",
      };
    },
  },
  {
    name: "ler_documento",
    title: "Ler o documento",
    description:
      "Devolve o HTML atual do documento: o aberto no editor desta conversa, ou um rascunho de contrato pelo rascunho_id (com as edições já feitas). Leia antes de editar.",
    kind: "draft",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: { ...DRAFT_ID_PROP } },
    async run(input, ctx) {
      const { rascunho_id } = parse(readDraft, input);
      if (ctx.document && (!rascunho_id || ctx.document.draftId === rascunho_id)) {
        return { html: ctx.document.html };
      }
      if (!rascunho_id) {
        throw new ValidationError("Não há documento aberto nesta conversa: use abrir_rascunho_contrato.");
      }
      const draft = await container.contractDrafts.get(rascunho_id);
      return { rascunho_id: draft.id, versao: draft.version, html: draft.html, link: contractDraftLink(draft) };
    },
  },
  {
    name: "substituir_trecho",
    title: "Editar um trecho",
    description:
      "Troca um trecho EXATO do HTML por outro. `trecho_atual` deve aparecer uma única vez (copie do ler_documento). Prefira trechos pequenos: só o que muda.",
    kind: "draft",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        ...DRAFT_ID_PROP,
        trecho_atual: { type: "string", description: "Trecho exato do HTML atual" },
        novo_trecho: { type: "string", description: "HTML que entra no lugar" },
      },
      required: ["trecho_atual", "novo_trecho"],
    },
    async run(input, ctx) {
      const { rascunho_id, trecho_atual, novo_trecho } = parse(replaceSnippet, input);
      return applyEdit(ctx, rascunho_id, (html) => {
        const at = locate(html, trecho_atual);
        return html.slice(0, at) + novo_trecho + html.slice(at + trecho_atual.length);
      });
    },
  },
  {
    name: "inserir_trecho",
    title: "Inserir um trecho",
    description: "Insere HTML novo logo DEPOIS de um trecho exato e único do documento (ex.: uma cláusula nova depois de outra).",
    kind: "draft",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        ...DRAFT_ID_PROP,
        depois_de: { type: "string", description: "Trecho exato, depois do qual inserir" },
        novo_trecho: { type: "string", description: "HTML a inserir" },
      },
      required: ["depois_de", "novo_trecho"],
    },
    async run(input, ctx) {
      const { rascunho_id, depois_de, novo_trecho } = parse(insertSnippet, input);
      return applyEdit(ctx, rascunho_id, (html) => {
        const end = locate(html, depois_de) + depois_de.length;
        return html.slice(0, end) + novo_trecho + html.slice(end);
      });
    },
  },
  {
    name: "remover_trecho",
    title: "Remover um trecho",
    description: "Remove um trecho exato e único do documento.",
    kind: "draft",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { ...DRAFT_ID_PROP, trecho: { type: "string", description: "Trecho exato a remover" } },
      required: ["trecho"],
    },
    async run(input, ctx) {
      const { rascunho_id, trecho } = parse(removeSnippet, input);
      return applyEdit(ctx, rascunho_id, (html) => {
        const at = locate(html, trecho);
        return html.slice(0, at) + html.slice(at + trecho.length);
      });
    },
  },
  {
    name: "reescrever_documento",
    title: "Reescrever o documento",
    description:
      "Substitui o documento INTEIRO. Só quando o pedido muda o texto todo; para ajustes, use substituir_trecho/inserir_trecho — reescrever arrisca mexer no que não foi pedido.",
    kind: "draft",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { ...DRAFT_ID_PROP, html: { type: "string", description: "O HTML completo novo" } },
      required: ["html"],
    },
    async run(input, ctx) {
      const { rascunho_id, html } = parse(rewrite, input);
      return applyEdit(ctx, rascunho_id, () => html);
    },
  },
  {
    name: "desfazer_alteracao_rascunho",
    title: "Desfazer a última alteração do rascunho",
    description:
      "Volta o rascunho de contrato (rascunho_id) ao texto anterior à última alteração, de quem quer que a tenha feito. Só quando a pessoa pedir para desfazer.",
    kind: "draft",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { rascunho_id: { type: "string", description: "Id do rascunho" } },
      required: ["rascunho_id"],
    },
    async run(input, ctx) {
      const { rascunho_id } = parse(readDraft, input);
      if (!rascunho_id) throw new ValidationError("Informe o rascunho_id.");
      const current = await container.contractDrafts.get(rascunho_id);
      const draft = await container.contractDrafts.undo(rascunho_id, current.version, {
        via: ctx.channel,
        userId: ctx.userId,
      });
      return savedDraft(draft);
    },
  },
];
