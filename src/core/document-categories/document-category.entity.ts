import type { DocumentOwnerType } from "../documents/document.entity";

/** A document category (Foto, Nota Fiscal, CRLV…) scoped to an owner type. */
export interface DocumentCategory {
  id: string;
  ownerType: DocumentOwnerType;
  name: string;
  slug: string;
}
