export const DOCUMENT_OWNER_TYPES = ["VEHICLE", "CUSTOMER", "RENTAL"] as const;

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
  signedAt: Date | null;
  createdAt: Date;
}

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024; // 15 MB

export const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

// Attachments may be images or PDFs (nota fiscal, CRLV… are often scanned PDFs).
export const ALLOWED_DOCUMENT_TYPES = [
  ...ALLOWED_IMAGE_TYPES,
  "application/pdf",
] as const;

export function isAllowedImageType(contentType: string): boolean {
  return (ALLOWED_IMAGE_TYPES as readonly string[]).includes(contentType);
}

export function isAllowedDocumentType(contentType: string): boolean {
  return (ALLOWED_DOCUMENT_TYPES as readonly string[]).includes(contentType);
}
