export const DOCUMENT_OWNER_TYPES = [
  "VEHICLE",
  "CUSTOMER",
  "RENTAL",
  "INSPECTION",
  "MAINTENANCE",
  "SUPPLIER",
  "COMPANY",
  "LEAD",
  "LEAD_ACTIVITY",
  "PROPOSAL",
  "REIMBURSEMENT",
  "PAYMENT",
  "DEBT",
  "DEBT_PAYMENT",
  "CUSTOMER_DEBT",
  "EXPENSE",
  "PARTNER_CONTRACT",
  /** Sent to the AI chat (owner = the staff member who sent it); re-owned when used (e.g. a customer's CNH). */
  "AI_ATTACHMENT",
  /** Staff user's own papers (ID, work contract...). */
  "USER",
  /** Partner's papers (ID, proof of address, articles of association...). */
  "PARTNER",
  /** Attachments of a staff note (Note); staff only. */
  "NOTE",
  /** Dashboard photo and photos of a maintenance request (the customer sees his own). */
  "MAINTENANCE_REQUEST",
  /** Photos/PDFs a customer sent the Estagiário on WhatsApp (staff only; copied to the request they become). */
  "SUPPORT_TICKET",
  /** Receipt of a payout paid to a partner (staff uploads; the partner sees it). */
  "PARTNER_PAYOUT_PAYMENT",
  /** Receipt of a partner's expense the company paid (staff uploads; the partner sees it). */
  "PARTNER_EXPENSE",
] as const;

export type DocumentOwnerType = (typeof DOCUMENT_OWNER_TYPES)[number];

/** A polymorphic document/attachment belonging to any owner. */
export interface Document {
  id: string;
  ownerType: DocumentOwnerType;
  ownerId: string;
  category: { id: string; name: string; slug: string } | null;
  filename: string;
  contentType: string;
  size: number;
  storageKey: string;
  url: string;
  provider: string | null;
  externalId: string | null;
  /** Set when a customer uploaded it from the portal (null = staff upload). */
  uploadedByCustomerId: string | null;
  signedAt: Date | null;
  createdAt: Date;
}

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024; // 15 MB

export const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic", // iOS camera default
  "image/heif",
] as const;

// Attachments may be images, PDFs (nota fiscal, CRLV… often scanned), texto e
// certificados (contrato social, .pem/.crt…). NOTA: uma chave PRIVADA (.key) de
// mTLS não deveria virar documento no bucket — ela mora cifrada na Integration
// (fieldCipher). Aqui é pra arquivos que o staff só guarda/consulta.
export const ALLOWED_DOCUMENT_TYPES = [
  ...ALLOWED_IMAGE_TYPES,
  "application/pdf",
  // Word (.docx): guardado como veio; a IA lê o texto.
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "application/x-pem-file",
  "application/pkix-cert",
  "application/x-x509-ca-cert",
  "application/pkcs8",
  "application/x-pkcs12",
] as const;

// Audio (a WhatsApp voice note is .ogg/.opus): any attachment may be one. On
// upload it is converted to MP3 (AudioTranscoder), the format every browser
// plays — Safari/iPhone does not play Ogg.
export const ALLOWED_AUDIO_TYPES = [
  "audio/ogg",
  "audio/opus",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "audio/aac",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/webm",
  "audio/amr",
  "audio/3gpp",
] as const;
export const AUDIO_EXTENSIONS = [
  ".ogg",
  ".oga",
  ".opus",
  ".mp3",
  ".m4a",
  ".aac",
  ".wav",
  ".webm",
  ".amr",
  ".3gp",
] as const;

// Certificados/chaves/txt costumam chegar com MIME vazio ou "octet-stream", então
// validamos TAMBÉM por extensão (o MIME sozinho não pega).
export const ALLOWED_DOCUMENT_EXTENSIONS = [
  ".txt",
  ".docx",
  ".pem",
  ".crt",
  ".cer",
  ".der",
  ".key",
  ".csr",
  ".p12",
  ".pfx",
  ...AUDIO_EXTENSIONS,
] as const;

// UI `accept` hints. `image/*` reliably surfaces the camera on mobile; server
// validation still uses the lists above.
export const IMAGE_ACCEPT = "image/*";
export const FILE_ACCEPT =
  "image/*,audio/*,application/pdf,text/plain,.txt,.docx,.pem,.crt,.cer,.der,.key,.csr,.p12,.pfx,.ogg,.opus";

/** An audio file, by MIME or by extension (WhatsApp sends .ogg as octet-stream). */
export function isAudioFile(contentType: string, filename?: string): boolean {
  if (contentType.startsWith("audio/")) return true;
  const lower = (filename ?? "").toLowerCase();
  return (AUDIO_EXTENSIONS as readonly string[]).some((ext) => lower.endsWith(ext));
}

/** Already MP3: no conversion needed. */
export function isMp3(contentType: string, filename?: string): boolean {
  return (
    contentType === "audio/mpeg" ||
    contentType === "audio/mp3" ||
    (filename ?? "").toLowerCase().endsWith(".mp3")
  );
}

export function isAllowedImageType(contentType: string): boolean {
  return (ALLOWED_IMAGE_TYPES as readonly string[]).includes(contentType);
}

function hasAllowedExtension(filename: string | undefined): boolean {
  if (!filename) return false;
  const lower = filename.toLowerCase();
  return (ALLOWED_DOCUMENT_EXTENSIONS as readonly string[]).some((ext) =>
    lower.endsWith(ext),
  );
}

/**
 * Allow by MIME OR by file extension — certs/keys/txt frequently arrive with an
 * empty or generic content type, so the extension is the reliable signal.
 */
export function isAllowedDocumentType(
  contentType: string,
  filename?: string,
): boolean {
  if ((ALLOWED_DOCUMENT_TYPES as readonly string[]).includes(contentType)) {
    return true;
  }
  if ((ALLOWED_AUDIO_TYPES as readonly string[]).includes(contentType)) {
    return true;
  }
  return hasAllowedExtension(filename);
}

/** Máximo de caracteres num nome digitado (mantém listas legíveis). */
export const MAX_FILENAME_LENGTH = 120;

/** Extensão (com o ponto, minúscula) de um nome de arquivo — "" se não tiver. */
function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  // dot > 0: ".gitignore" é nome, não extensão.
  return dot > 0 ? filename.slice(dot).toLowerCase() : "";
}

/**
 * Normaliza um nome de arquivo digitado pelo usuário (renomear anexo).
 *
 * A extensão vem SEMPRE do arquivo real (`originalFilename`) — os bytes não
 * mudam ao renomear, e é a extensão que valida o tipo (`isAllowedDocumentType`)
 * e diz ao sistema operacional como abrir o download. Retorna "" quando o nome
 * digitado não sobra nada de válido (o serviço traduz isso em erro).
 */
export function sanitizeFilename(
  input: string,
  originalFilename: string,
): string {
  const cleaned = input
    .replace(/[\\/]/g, "-") // separadores de caminho
    .replace(/[\x00-\x1f<>:"|?*]/g, "") // controle + ilegais no Windows
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\-\s]+/, "") // nada de arquivo oculto / caminho relativo
    .trim();
  if (!cleaned) return "";

  const ext = extensionOf(originalFilename);
  // Se o usuário já digitou a extensão certa, não duplica.
  const base =
    ext && extensionOf(cleaned) === ext
      ? cleaned.slice(0, cleaned.length - ext.length)
      : cleaned;
  const trimmed = base.trim().slice(0, MAX_FILENAME_LENGTH).trim();
  return trimmed ? `${trimmed}${ext}` : "";
}
