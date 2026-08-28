import type { DocumentOwnerType } from "../documents/document.entity";
import type { DocumentCategory } from "./document-category.entity";

export interface DocumentCategoryRepository {
  findById(id: string): Promise<DocumentCategory | null>;
  listByOwnerType(ownerType: DocumentOwnerType): Promise<DocumentCategory[]>;
}
