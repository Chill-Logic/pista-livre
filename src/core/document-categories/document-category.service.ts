import type { DocumentOwnerType } from "../documents/document.entity";
import type { DocumentCategory } from "./document-category.entity";
import type { DocumentCategoryRepository } from "./document-category.repository";

export class DocumentCategoryService {
  constructor(private readonly repo: DocumentCategoryRepository) {}

  listForOwner(ownerType: DocumentOwnerType): Promise<DocumentCategory[]> {
    return this.repo.listByOwnerType(ownerType);
  }
}
