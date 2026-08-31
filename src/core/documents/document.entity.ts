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
  "text/plain",
  "application/x-pem-file",
  "application/pkix-cert",
  "application/x-x509-ca-cert",
  "application/pkcs8",
  "application/x-pkcs12",
] as const;

// Certificados/chaves/txt costumam chegar com MIME vazio ou "octet-stream", então
// validamos TAMBÉM por extensão (o MIME sozinho não pega).
export const ALLOWED_DOCUMENT_EXTENSIONS = [
  ".txt",
  ".pem",
  ".crt",
  ".cer",
  ".der",
  ".key",
  ".csr",
  ".p12",
  ".pfx",
] as const;

// UI `accept` hints. `image/*` reliably surfaces the camera on mobile; server
// validation still uses the lists above.
export const IMAGE_ACCEPT = "image/*";
export const FILE_ACCEPT =
  "image/*,application/pdf,text/plain,.txt,.pem,.crt,.cer,.der,.key,.csr,.p12,.pfx";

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
  return hasAllowedExtension(filename);
}
