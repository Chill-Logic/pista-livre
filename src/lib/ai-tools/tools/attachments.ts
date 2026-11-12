import { env } from "@/infra/config/env";
import { RECENT_ATTACHMENT_DAYS } from "../attachment-constants";
import { aiAttachmentsPageUrl, listRecentAiAttachments } from "../attachments";
import type { AiTool } from "../shared";
import { createUploadToken } from "../upload-links";

/** Where the upload link points: the backend's public origin (same as the MCP's). */
const apiBase = () => env.APP_URL.replace(/\/$/, "");

/**
 * The files the person sent to the AI (chat or the "Enviar documentos" page)
 * and not yet filed: an MCP client can't upload bytes, so the person sends
 * them in the system and the model refers to them by id.
 */
export const ATTACHMENT_TOOLS: AiTool[] = [
  {
    name: "listar_anexos_enviados",
    title: "Listar documentos enviados",
    description: `Lista os arquivos (fotos/PDFs de CNH, RG, comprovante, ficha) que a pessoa enviou ao sistema nos últimos ${RECENT_ATTACHMENT_DAYS} dias e ainda não foram guardados em um cadastro, com o anexo_id de cada um — use os ids em cadastrar_cliente/anexar_documentos_ao_cliente. Fora do sistema (MCP) você não consegue enviar o arquivo: peça à pessoa para enviá-lo pelo link devolvido aqui. Leia o conteúdo dos documentos no anexo que a pessoa colocou na sua própria conversa.`,
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run(_input, ctx) {
      const rows = await listRecentAiAttachments(ctx.userId);
      return {
        anexos: rows.map((row) => ({
          anexo_id: row.id,
          nome: row.filename,
          tipo: row.contentType === "application/pdf" ? "PDF" : "imagem",
          enviado_em: row.createdAt.toISOString(),
        })),
        link_para_enviar: aiAttachmentsPageUrl(),
      };
    },
  },
  {
    name: "link_para_enviar_arquivo",
    title: "Link para enviar arquivo",
    description:
      "Só para quem consegue rodar comandos (Claude Code, Codex, scripts): devolve um link de envio que vale 10 minutos, em nome da pessoa, para mandar fotos/PDFs (recibo, nota, comprovante, CNH) direto do computador, sem passar o arquivo pela conversa. Mande UM arquivo por chamada com curl (exemplo na resposta); cada envio devolve o anexo_id para usar em registrar_manutencao, lancar_debito_cliente, cadastrar_cliente ou anexar_documentos_ao_cliente. Imagem JPG/PNG/WebP até 5 MB ou PDF até 15 MB. Sem terminal, peça para a pessoa enviar pela página de listar_anexos_enviados.",
    kind: "read",
    channels: ["mcp"],
    inputSchema: { type: "object", properties: {} },
    // The link IS the credential: the audit says one was given, never which.
    auditRedact: (result) => ({ ...(result as object), url: "***", como_enviar: "***" }),
    async run(_input, ctx) {
      const { token, expiresAt } = createUploadToken(env.AUTH_SECRET, ctx.userId);
      const url = `${apiBase()}/api/mcp/uploads/${token}`;
      return {
        url,
        vale_ate: expiresAt.toISOString(),
        como_enviar: `curl -sS -X POST --data-binary @"<caminho do arquivo>" -H "Content-Type: application/octet-stream" "${url}?nome=<nome-do-arquivo.jpg>"`,
        resposta: "{ anexo_id, nome, tipo }",
      };
    },
  },
];
