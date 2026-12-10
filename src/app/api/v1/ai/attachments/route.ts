import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { listRecentAiAttachments, saveAiAttachment } from "@/lib/ai-tools/attachments";
import type { Document } from "@/core/documents/document.entity";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { hitRateLimit } from "@/lib/rate-limit";

export const OPTIONS = preflight;

/** A person attaching a burst of photos is fine; a script is not. */
const RATE = { limit: 60, windowMs: 60_000 };

async function readFile(req: Request): Promise<{ filename: string; body: Buffer }> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    // A chatbot or script: {filename, data (base64)} — what's checked is the bytes.
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const data = typeof body.data === "string" ? body.data.replace(/^data:[^,]*,/, "") : "";
    if (!data) throw new ValidationError("Envie o arquivo em `data` (base64)", { file: "Envie um arquivo" });
    return { filename: String(body.filename ?? "anexo"), body: Buffer.from(data, "base64") };
  }
  const form = await req.formData().catch(() => {
    throw new ValidationError("Envie multipart/form-data (campo file) ou JSON {filename, data}");
  });
  const file = form.get("file");
  if (!file || typeof file === "string") {
    throw new ValidationError("Selecione um arquivo", { file: "Selecione um arquivo" });
  }
  return { filename: file.name, body: Buffer.from(await file.arrayBuffer()) };
}

/**
 * POST /api/v1/ai/attachments — multipart (`file`) or JSON `{filename, data
 * (base64)}` → 201 document {id, filename, contentType, size, url, …}. A file
 * for the AI chat: image (JPG/PNG/WebP, 5 MB), PDF or Word .docx (15 MB; the
 * model reads its text), checked by its bytes (HEIC → 422 with how to fix). Kept as a Document owned by who sent it
 * (AI_ATTACHMENT) until a tool files it under a customer. The chat then sends
 * only the ids (`attachmentIds`): the model never carries the bytes.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  if (!hitRateLimit(`ai-attachments:${staff.id}`, RATE).allowed) {
    throw new ValidationError("Muitos anexos em pouco tempo. Aguarde um minuto.");
  }
  const doc = await saveAiAttachment(staff.id, await readFile(req));
  return NextResponse.json(toDocumentDto(doc), { status: 201 });
});

/**
 * GET /api/v1/ai/attachments → {items[document]}: what this person sent to the
 * AI in the last 7 days and is still unfiled (newest first, up to 30). The
 * "Enviar documentos para a IA" page; an MCP client sees the same list
 * (listar_anexos_enviados).
 */
export const GET = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const rows = await listRecentAiAttachments(staff.id);
  return NextResponse.json({ items: rows.map((row) => toDocumentDto({ ...row, category: null } as unknown as Document)) });
});
