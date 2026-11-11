import type { Document } from "@/core/documents/document.entity";
import { ValidationError } from "@/core/shared/errors";
import { env } from "@/infra/config/env";
import { RECENT_ATTACHMENT_DAYS } from "./attachment-constants";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import type { AgentAttachment, AgentAttachmentType } from "@/infra/ai/agent/agent";

/** Photos the models read well, and PDFs. */
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const PDF_MAX_BYTES = 15 * 1024 * 1024;
/** Per message, and for the whole conversation the model sees again. */
export const MAX_ATTACHMENTS_PER_MESSAGE = 5;
export const MAX_ATTACHMENTS_PER_CHAT = 10;

/** What the file IS (its first bytes), never what it says it is. */
export function sniffAttachmentType(body: Buffer): AgentAttachmentType | "heic" | null {
  if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return "image/jpeg";
  if (body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (body.length >= 12 && body.toString("ascii", 0, 4) === "RIFF" && body.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  if (body.length >= 5 && body.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  if (body.length >= 12 && body.toString("ascii", 4, 8) === "ftyp" && /^(heic|heix|mif1|msf1)/.test(body.toString("ascii", 8, 12))) {
    return "heic";
  }
  return null;
}

const EXTENSION: Record<AgentAttachmentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** A readable name with the extension of what the file really is. */
function attachmentName(filename: string, type: AgentAttachmentType): string {
  const base = filename.replace(/\.[^./\\]+$/, "").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 80);
  return `${base || "anexo"}.${EXTENSION[type]}`;
}

/**
 * Stores a file sent to the AI chat (a CNH photo, a PDF): checked by its
 * bytes and size, kept as a Document owned by who sent it (AI_ATTACHMENT)
 * until a tool gives it a real owner (the customer, with a category).
 */
export async function saveAiAttachment(
  userId: string,
  file: { filename: string; body: Buffer },
): Promise<Document> {
  const type = sniffAttachmentType(file.body);
  if (type === "heic") {
    throw new ValidationError("Foto em HEIC (iPhone) não é lida pela IA. Envie em JPG ou PNG (no iPhone: Ajustes › Câmera › Formatos › Mais compatível).");
  }
  if (!type) throw new ValidationError("Envie uma imagem (JPG, PNG, WebP) ou um PDF.");
  const max = type === "application/pdf" ? PDF_MAX_BYTES : IMAGE_MAX_BYTES;
  if (file.body.byteLength > max) {
    throw new ValidationError(type === "application/pdf" ? "PDF acima de 15 MB." : "Imagem acima de 5 MB.");
  }
  if (file.body.byteLength === 0) throw new ValidationError("Arquivo vazio.");
  return container.documents.attach({
    ownerType: "AI_ATTACHMENT",
    ownerId: userId,
    categoryId: null,
    filename: attachmentName(file.filename, type),
    contentType: type,
    body: file.body,
  });
}

/**
 * The files of a conversation, as the model reads them. Staff read every
 * document anyway; still, only images and PDFs, and only what exists.
 */
export async function loadAiAttachments(ids: string[]): Promise<AgentAttachment[]> {
  const unique = [...new Set(ids)].slice(0, MAX_ATTACHMENTS_PER_CHAT);
  if (unique.length === 0) return [];
  const docs = await prisma.document.findMany({ where: { id: { in: unique } } });
  const byId = new Map(docs.map((d) => [d.id, d]));
  const files: AgentAttachment[] = [];
  for (const id of unique) {
    const doc = byId.get(id);
    if (!doc) throw new ValidationError("Um dos anexos não existe mais. Envie de novo.");
    const data = await container.documents.readFile(doc.storageKey);
    if (!data) throw new ValidationError(`Não foi possível ler o anexo "${doc.filename}".`);
    const type = sniffAttachmentType(data);
    if (!type || type === "heic") throw new ValidationError(`O anexo "${doc.filename}" não é imagem nem PDF.`);
    files.push({ id: doc.id, filename: doc.filename, mediaType: type, data });
  }
  return files;
}

/** Ids sent by the screen (strings only, capped). */
export function readAttachmentIds(value: unknown, max = MAX_ATTACHMENTS_PER_MESSAGE): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 60);
  if (ids.length > max) throw new ValidationError(`No máximo ${max} anexos por mensagem.`);
  return ids;
}

export { RECENT_ATTACHMENT_DAYS };

/** The files this person sent to the AI and that are still unfiled, newest first. */
export async function listRecentAiAttachments(userId: string) {
  const since = new Date(Date.now() - RECENT_ATTACHMENT_DAYS * 24 * 60 * 60 * 1000);
  return prisma.document.findMany({
    where: { ownerType: "AI_ATTACHMENT", ownerId: userId, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
}

/** Where a person sends files to the AI from the management app (for MCP clients). */
export const aiAttachmentsPageUrl = () => `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/ia/anexos`;
