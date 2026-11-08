import { NextResponse } from "next/server";
import type { Document } from "@/core/documents/document.entity";
import { container } from "@/infra/container";
import { toDocumentDto, withSignatures } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { documentTree, searchDocuments } from "@/lib/document-tree";

export const OPTIONS = preflight;

const withOwner = (d: Document) => ({
  ...toDocumentDto(d),
  ownerType: d.ownerType,
  ownerId: d.ownerId,
});

/**
 * GET /api/v1/documents/tree?path= → the gestão's folder browser:
 * { path, breadcrumbs[{label, path|null}], folders[{label, count, path}],
 *   files[Document + ownerType, ownerId, signature{requestId,status}|null], owner{type,id}|null }.
 * `files` only at a category (leaf) folder. With `?q=` it's the cross-type
 * search instead: { query, results[{document, location, path}] } (≤ 100).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();

  if (q) {
    const hits = await searchDocuments(q);
    return NextResponse.json(await withSignatures({
      query: q,
      results: hits.map((h) => ({
        document: withOwner(h.document),
        location: h.location,
        path: h.path,
      })),
    }));
  }

  const tree = await documentTree(url.searchParams.get("path") ?? "");
  // Files under a signature request can't be deleted (FK cascade) — flag them.
  const signatures = tree.files.length
    ? await container.signatureRequests.byDocumentIds(tree.files.map((f) => f.id))
    : [];
  const signatureByDoc = new Map(signatures.map((s) => [s.documentId, s]));

  return NextResponse.json(await withSignatures({
    ...tree,
    files: tree.files.map((f) => {
      const s = signatureByDoc.get(f.id);
      return {
        ...withOwner(f),
        signature: s ? { requestId: s.id, status: s.status } : null,
      };
    }),
  }));
});
