import type { Document } from "@/core/documents/document.entity";
import { container } from "@/infra/container";

/**
 * A document as the SPA sees it. `url` is the authenticated `/api/files/...`
 * route, relative to the server root (fetch it with the Bearer → blob).
 */
export function toDocumentDto(d: Document) {
  return {
    id: d.id,
    category: d.category ? { id: d.category.id, name: d.category.name, slug: d.category.slug } : null,
    fileName: d.filename,
    contentType: d.contentType,
    size: d.size,
    url: d.url,
    createdAt: d.createdAt,
  };
}

type DocumentDto = ReturnType<typeof toDocumentDto>;
type Signature = { requestId: string; status: string } | null;

const isDocumentDto = (v: unknown): v is DocumentDto & { signature?: Signature } =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as DocumentDto).id === "string" &&
  typeof (v as DocumentDto).fileName === "string" &&
  typeof (v as DocumentDto).url === "string" &&
  "contentType" in v;

/**
 * Adds `signature: {requestId, status}|null` to EVERY document DTO inside a
 * staff payload (any depth — documents hang off payments, maintenances…), in
 * ONE query. The latest request of each PDF wins. Mutates and returns the
 * payload. Staff-only: the portal never sees signature internals.
 */
export async function withSignatures<T>(payload: T): Promise<T> {
  const found: (DocumentDto & { signature?: Signature })[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (isDocumentDto(v)) found.push(v);
    else if (v && typeof v === "object" && !(v instanceof Date)) Object.values(v).forEach(walk);
  };
  walk(payload);
  if (!found.length) return payload;
  const requests = await container.signatureRequests.byDocumentIds([
    ...new Set(found.map((d) => d.id)),
  ]);
  const latest = new Map<string, Signature>();
  for (const r of [...requests].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    latest.set(r.documentId, { requestId: r.id, status: r.status });
  }
  for (const d of found) d.signature = latest.get(d.id) ?? null;
  return payload;
}
