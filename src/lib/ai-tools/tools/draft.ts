import { z } from "zod";
import type { AiToolContext } from "@/core/ai-tools/ai-tool.entity";
import { ValidationError } from "@/core/shared/errors";
import { type AiTool, parse } from "../shared";

const replaceSnippet = z.object({ trecho_atual: z.string().min(1), novo_trecho: z.string() });
const insertSnippet = z.object({ depois_de: z.string().min(1), novo_trecho: z.string().min(1) });
const removeSnippet = z.object({ trecho: z.string().min(1) });
const rewrite = z.object({ html: z.string().min(1) });

function documentOf(ctx: AiToolContext) {
  if (!ctx.document) throw new ValidationError("Não há documento aberto nesta conversa.");
  return ctx.document;
}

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

/** The document open in the editor (chat only): edits it in place, saves nothing. */
export const DRAFT_TOOLS: AiTool[] = [
  {
    name: "ler_documento",
    title: "Ler o documento",
    description: "Devolve o HTML atual do documento aberto no editor (com as edições já feitas nesta conversa). Leia antes de editar.",
    kind: "draft",
    channels: ["chat"],
    inputSchema: { type: "object", properties: {} },
    async run(_input, ctx) {
      return { html: documentOf(ctx).html };
    },
  },
  {
    name: "substituir_trecho",
    title: "Editar um trecho",
    description:
      "Troca um trecho EXATO do HTML por outro. `trecho_atual` deve aparecer uma única vez (copie do ler_documento). Prefira trechos pequenos: só o que muda.",
    kind: "draft",
    channels: ["chat"],
    inputSchema: {
      type: "object",
      properties: {
        trecho_atual: { type: "string", description: "Trecho exato do HTML atual" },
        novo_trecho: { type: "string", description: "HTML que entra no lugar" },
      },
      required: ["trecho_atual", "novo_trecho"],
    },
    async run(input, ctx) {
      const { trecho_atual, novo_trecho } = parse(replaceSnippet, input);
      const doc = documentOf(ctx);
      const at = locate(doc.html, trecho_atual);
      doc.html = doc.html.slice(0, at) + novo_trecho + doc.html.slice(at + trecho_atual.length);
      return { ok: true };
    },
  },
  {
    name: "inserir_trecho",
    title: "Inserir um trecho",
    description: "Insere HTML novo logo DEPOIS de um trecho exato e único do documento (ex.: uma cláusula nova depois de outra).",
    kind: "draft",
    channels: ["chat"],
    inputSchema: {
      type: "object",
      properties: {
        depois_de: { type: "string", description: "Trecho exato, depois do qual inserir" },
        novo_trecho: { type: "string", description: "HTML a inserir" },
      },
      required: ["depois_de", "novo_trecho"],
    },
    async run(input, ctx) {
      const { depois_de, novo_trecho } = parse(insertSnippet, input);
      const doc = documentOf(ctx);
      const end = locate(doc.html, depois_de) + depois_de.length;
      doc.html = doc.html.slice(0, end) + novo_trecho + doc.html.slice(end);
      return { ok: true };
    },
  },
  {
    name: "remover_trecho",
    title: "Remover um trecho",
    description: "Remove um trecho exato e único do documento.",
    kind: "draft",
    channels: ["chat"],
    inputSchema: {
      type: "object",
      properties: { trecho: { type: "string", description: "Trecho exato a remover" } },
      required: ["trecho"],
    },
    async run(input, ctx) {
      const { trecho } = parse(removeSnippet, input);
      const doc = documentOf(ctx);
      const at = locate(doc.html, trecho);
      doc.html = doc.html.slice(0, at) + doc.html.slice(at + trecho.length);
      return { ok: true };
    },
  },
  {
    name: "reescrever_documento",
    title: "Reescrever o documento",
    description:
      "Substitui o documento INTEIRO. Só quando o pedido muda o texto todo; para ajustes, use substituir_trecho/inserir_trecho — reescrever arrisca mexer no que não foi pedido.",
    kind: "draft",
    channels: ["chat"],
    inputSchema: {
      type: "object",
      properties: { html: { type: "string", description: "O HTML completo novo" } },
      required: ["html"],
    },
    async run(input, ctx) {
      const { html } = parse(rewrite, input);
      documentOf(ctx).html = html;
      return { ok: true };
    },
  },
];
