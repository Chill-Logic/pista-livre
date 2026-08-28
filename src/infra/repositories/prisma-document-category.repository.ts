import type {
  PrismaClient,
  DocumentCategory as DocumentCategoryRow,
} from "@prisma/client";
import type { DocumentOwnerType } from "@/core/documents/document.entity";
import type { DocumentCategory } from "@/core/document-categories/document-category.entity";
import type { DocumentCategoryRepository } from "@/core/document-categories/document-category.repository";

function toEntity(row: DocumentCategoryRow): DocumentCategory {
  return {
    id: row.id,
    ownerType: row.ownerType as DocumentOwnerType,
    name: row.name,
    slug: row.slug,
  };
}

export class PrismaDocumentCategoryRepository
  implements DocumentCategoryRepository
{
  constructor(private readonly db: PrismaClient) {}

  async findById(id: string): Promise<DocumentCategory | null> {
    const row = await this.db.documentCategory.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async listByOwnerType(
    ownerType: DocumentOwnerType,
  ): Promise<DocumentCategory[]> {
    const rows = await this.db.documentCategory.findMany({
      where: { ownerType },
      orderBy: { name: "asc" },
    });
    return rows.map(toEntity);
  }
}
