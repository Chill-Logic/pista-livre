import type { Document } from "@/core/documents/document.entity";

/**
 * A document as the SPA sees it. `url` is the authenticated `/api/files/...`
 * route, relative to the server root (fetch it with the Bearer → blob).
 */
export function toDocumentDto(d: Document) {
  return {
    id: d.id,
    category: d.category ? { id: d.category.id, name: d.category.name } : null,
    fileName: d.filename,
    contentType: d.contentType,
    size: d.size,
    url: d.url,
    createdAt: d.createdAt,
  };
}
