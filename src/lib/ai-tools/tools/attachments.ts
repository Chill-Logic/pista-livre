import { RECENT_ATTACHMENT_DAYS } from "../attachment-constants";
import { aiAttachmentsPageUrl, listRecentAiAttachments } from "../attachments";
import type { AiTool } from "../shared";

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
];
