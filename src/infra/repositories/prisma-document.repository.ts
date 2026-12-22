import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  Document,
  DocumentOwnerType,
} from "@/core/documents/document.entity";
import type {
  CreateDocumentData,
  DocumentRepository,
  UpdateDocumentData,
} from "@/core/documents/document.repository";

const documentInclude = { category: true } satisfies Prisma.DocumentInclude;

type DocumentRow = Prisma.DocumentGetPayload<{ include: typeof documentInclude }>;

function toEntity(row: DocumentRow): Document {
  return {
    id: row.id,
    ownerType: row.ownerType as DocumentOwnerType,
    ownerId: row.ownerId,
    category: row.category
      ? { id: row.category.id, name: row.category.name, slug: row.category.slug }
      : null,
    filename: row.filename,
    contentType: row.contentType,
    size: row.size,
    storageKey: row.storageKey,
    url: row.url,
    provider: row.provider,
    externalId: row.externalId,
    uploadedByCustomerId: row.uploadedByCustomerId,
    signedAt: row.signedAt,
    createdAt: row.createdAt,
  };
}

/**
 * Files in quarantine (sent through a public form by a suspect lead) are
 * left out of EVERY read here: screens, download (/api/files resolves by
 * storageKey), search and the assistant never see them until the team trusts
 * the customer. They may be malicious; nothing opens them meanwhile.
 */
const VISIBLE = { quarantinedAt: null } as const;

export class PrismaDocumentRepository implements DocumentRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateDocumentData): Promise<Document> {
    const row = await this.db.document.create({
      data: {
        ownerType: data.ownerType,
        ownerId: data.ownerId,
        categoryId: data.categoryId ?? null,
        filename: data.filename,
        contentType: data.contentType,
        size: data.size,
        storageKey: data.storageKey,
        url: data.url,
        provider: data.provider ?? null,
        externalId: data.externalId ?? null,
        uploadedByCustomerId: data.uploadedByCustomerId ?? null,
      },
      include: documentInclude,
    });
    return toEntity(row);
  }

  async findById(id: string): Promise<Document | null> {
    const row = await this.db.document.findFirst({
      where: { id, ...VISIBLE },
      include: documentInclude,
    });
    return row ? toEntity(row) : null;
  }

  async findByIds(ids: string[]): Promise<Document[]> {
    const rows = await this.db.document.findMany({
      where: { id: { in: ids }, ...VISIBLE },
      include: documentInclude,
    });
    return rows.map(toEntity);
  }

  async findByStorageKey(storageKey: string): Promise<Document | null> {
    const row = await this.db.document.findFirst({
      where: { storageKey, ...VISIBLE },
      include: documentInclude,
    });
    return row ? toEntity(row) : null;
  }

  async listAll(): Promise<Document[]> {
    const rows = await this.db.document.findMany({
      where: VISIBLE,
      include: documentInclude,
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async listByOwner(
    ownerType: DocumentOwnerType,
    ownerId: string,
  ): Promise<Document[]> {
    const rows = await this.db.document.findMany({
      where: { ownerType, ownerId, ...VISIBLE },
      include: documentInclude,
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async listByOwnerIds(
    ownerType: DocumentOwnerType,
    ownerIds: string[],
  ): Promise<Document[]> {
    if (ownerIds.length === 0) return [];
    const rows = await this.db.document.findMany({
      where: { ownerType, ownerId: { in: ownerIds }, ...VISIBLE },
      include: documentInclude,
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async update(id: string, data: UpdateDocumentData): Promise<Document> {
    const row = await this.db.document.update({
      where: { id },
      data: {
        categoryId: data.categoryId,
        filename: data.filename,
        contentType: data.contentType,
        size: data.size,
        storageKey: data.storageKey,
        url: data.url,
      },
      include: documentInclude,
    });
    return toEntity(row);
  }

  async markSigned(id: string, signedAt: Date): Promise<Document> {
    const row = await this.db.document.update({
      where: { id },
      data: { signedAt },
      include: documentInclude,
    });
    return toEntity(row);
  }

  async delete(id: string): Promise<void> {
    await this.db.document.delete({ where: { id } });
  }
}
