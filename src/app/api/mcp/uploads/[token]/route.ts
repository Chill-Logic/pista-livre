import { isDomainError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { env } from "@/infra/config/env";
import { prisma } from "@/infra/db/prisma";
import { saveAiAttachment } from "@/lib/ai-tools/attachments";
import { readUploadToken } from "@/lib/ai-tools/upload-links";
import { OPEN_CORS, openPreflight, requestMeta } from "@/lib/oauth/http";
import { hitRateLimit } from "@/lib/rate-limit";

export const OPTIONS = openPreflight;

/** A burst of receipts is fine; a loop is not. */
const RATE = { limit: 30, windowMs: 60_000 };
/** Above the biggest file accepted (PDF, 15 MB): refuse before reading it all. */
const MAX_BODY = 16 * 1024 * 1024;

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...OPEN_CORS },
  });
}

/**
 * POST /api/mcp/uploads/<token>?nome=recibo.jpg — the raw file as the body
 * (or multipart `file`). The token comes from the MCP tool
 * link_para_enviar_arquivo: valid 10 min, bound to the person who asked.
 * → 201 {anexo_id, nome, tipo}: an unfiled AI attachment of that person, the
 * same as one sent on the "Enviar documentos" page. Audited.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const meta = requestMeta(req);
  const { token } = await params;
  const who = readUploadToken(env.AUTH_SECRET, token);
  const user = who ? await prisma.user.findUnique({ where: { id: who.userId }, select: { id: true } }) : null;
  if (!user) {
    await container.aiPermissions.audit({
      channel: "mcp", method: "attachment.upload", ...meta, input: { token: "***" }, ok: false, error: "invalid_upload_link",
    });
    return reply(401, { error: "Link de envio inválido ou expirado. Peça outro (link_para_enviar_arquivo)." });
  }
  if (!hitRateLimit(`mcp-upload:${user.id}`, RATE).allowed) {
    return reply(429, { error: "Muitos envios em pouco tempo. Aguarde um minuto." });
  }
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) {
    return reply(413, { error: "Arquivo grande demais (imagem até 5 MB, PDF e áudio até 15 MB)." });
  }

  const url = new URL(req.url);
  let file: { filename: string; body: Buffer };
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    const part = form?.get("file");
    if (!part || typeof part === "string") return reply(422, { error: "Envie o arquivo no campo `file`." });
    file = { filename: part.name, body: Buffer.from(await part.arrayBuffer()) };
  } else {
    file = { filename: url.searchParams.get("nome") ?? "anexo", body: Buffer.from(await req.arrayBuffer()) };
  }
  if (file.body.byteLength > MAX_BODY) return reply(413, { error: "Arquivo grande demais." });

  try {
    const doc = await saveAiAttachment(user.id, file);
    const out = {
      anexo_id: doc.id,
      nome: doc.filename,
      tipo: doc.contentType === "application/pdf" ? "PDF" : doc.contentType.startsWith("audio/") ? "áudio" : doc.contentType.includes("wordprocessingml") ? "Word" : "imagem",
    };
    await container.aiPermissions.audit({
      channel: "mcp", method: "attachment.upload", userId: user.id, ...meta,
      input: { token: "***", nome: file.filename, bytes: file.body.byteLength }, output: out, ok: true,
    });
    return reply(201, out);
  } catch (error) {
    const message = isDomainError(error) ? error.message : "Falha ao guardar o arquivo.";
    if (!isDomainError(error)) console.error("[mcp-upload]", error);
    await container.aiPermissions.audit({
      channel: "mcp", method: "attachment.upload", userId: user.id, ...meta,
      input: { token: "***", nome: file.filename, bytes: file.body.byteLength }, ok: false, error: message,
    });
    return reply(isDomainError(error) ? 422 : 500, { error: message });
  }
}
