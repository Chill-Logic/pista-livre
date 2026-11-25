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

/**
 * An audio file by its first bytes (a WhatsApp voice note is Ogg): its
 * extension, or null. The model doesn't hear it — it is only kept to be filed
 * (a note, a record), and the documents service turns it into MP3.
 */
export function sniffAudio(body: Buffer): { ext: string; type: string } | null {
  const ascii = (from: number, to: number) => (body.length >= to ? body.toString("ascii", from, to) : "");
  if (ascii(0, 4) === "OggS") return { ext: "ogg", type: "audio/ogg" };
  if (ascii(0, 3) === "ID3" || (body.length >= 2 && body[0] === 0xff && (body[1] & 0xe0) === 0xe0)) {
    return { ext: "mp3", type: "audio/mpeg" };
  }
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return { ext: "wav", type: "audio/wav" };
  if (body.length >= 4 && body.readUInt32BE(0) === 0x1a45dfa3) return { ext: "webm", type: "audio/webm" };
  if (ascii(0, 5) === "#!AMR") return { ext: "amr", type: "audio/amr" };
  if (ascii(4, 8) === "ftyp" && /^(M4A |M4B |mp42|isom|dash)/.test(ascii(8, 12))) {
    return { ext: "m4a", type: "audio/mp4" };
  }
  return null;
}
const AUDIO_MAX_BYTES = 15 * 1024 * 1024;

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
  if (!type) {
    const audio = sniffAudio(file.body);
    if (!audio) throw new ValidationError("Envie uma imagem (JPG, PNG, WebP), um PDF ou um áudio.");
    if (file.body.byteLength > AUDIO_MAX_BYTES) throw new ValidationError("Áudio acima de 15 MB.");
    const base = file.filename.replace(/\.[^./\\]+$/, "").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 80);
    return container.documents.attach({
      ownerType: "AI_ATTACHMENT",
      ownerId: userId,
      categoryId: null,
      filename: `${base || "audio"}.${audio.ext}`,
      contentType: audio.type,
      body: file.body,
    });
  }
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
    // Audio is only filed, never read by the model.
    if (doc.contentType.startsWith("audio/")) continue;
    const data = await container.documents.readFile(doc.storageKey);
    if (!data) throw new ValidationError(`Não foi possível ler o anexo "${doc.filename}".`);
    const type = sniffAttachmentType(data);
    if (!type || type === "heic") throw new ValidationError(`O anexo "${doc.filename}" não é imagem nem PDF.`);
    files.push({ id: doc.id, filename: doc.filename, mediaType: type, data });
  }
  return files;
}

/** Files a read tool may hand to the model at once (each image costs tokens). */
export const MAX_TOOL_FILES = 6;

/**
 * Files a tool hands over to be SEEN (a refund's receipts, the odometer photo):
 * any stored document, by id. Unlike the person's attachments, a file that
 * can't be read is skipped (with its name in `skipped`), never an error — the
 * rest of the answer still matters.
 */
export async function loadToolFiles(ids: string[]): Promise<{ files: AgentAttachment[]; skipped: string[] }> {
  const unique = [...new Set(ids)].slice(0, MAX_TOOL_FILES);
  if (!unique.length) return { files: [], skipped: [] };
  const docs = await prisma.document.findMany({ where: { id: { in: unique } } });
  const files: AgentAttachment[] = [];
  const skipped: string[] = [];
  for (const doc of docs) {
    if (doc.contentType.startsWith("audio/")) continue;
    const data = await container.documents.readFile(doc.storageKey).catch(() => null);
    const type = data ? sniffAttachmentType(data) : null;
    const max = type === "application/pdf" ? PDF_MAX_BYTES : IMAGE_MAX_BYTES;
    if (!data || !type || type === "heic" || data.byteLength > max) {
      skipped.push(doc.filename);
      continue;
    }
    files.push({ id: doc.id, filename: doc.filename, mediaType: type, data });
  }
  return { files, skipped };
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
