import type { Document, DocumentOwnerType } from "./document.entity";

export interface CreateDocumentData {
  ownerType: DocumentOwnerType;
  ownerId: string;
  categoryId?: string | null;
  filename: string;
  contentType: string;
  size: number;
  storageKey: string;
  url: string;
  provider?: string | null;
  externalId?: string | null;
  uploadedByCustomerId?: string | null;
}

export interface UpdateDocumentData {
  categoryId?: string | null;
  filename?: string;
  contentType?: string;
  size?: number;
  storageKey?: string;
  url?: string;
}

export interface DocumentRepository {
  create(data: CreateDocumentData): Promise<Document>;
  findById(id: string): Promise<Document | null>;
  findByIds(ids: string[]): Promise<Document[]>;
  findByStorageKey(storageKey: string): Promise<Document | null>;
  listAll(): Promise<Document[]>;
  listByOwner(
    ownerType: DocumentOwnerType,
    ownerId: string,
  ): Promise<Document[]>;
  /** Documentos de VÁRIOS donos do mesmo tipo, numa query (listas com N itens). */
  listByOwnerIds(
    ownerType: DocumentOwnerType,
    ownerIds: string[],
  ): Promise<Document[]>;
  findByExternalId(
    provider: string,
    externalId: string,
  ): Promise<Document | null>;
  update(id: string, data: UpdateDocumentData): Promise<Document>;
  markSigned(id: string, signedAt: Date): Promise<Document>;
  delete(id: string): Promise<void>;
}
