import { NextResponse } from "next/server";
import { z } from "zod";
import { container } from "@/infra/container";
import {
  apiRoute,
  matchesSearch,
  pageOf,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import { SIGNATURE_REQUEST_STATUSES } from "@/core/signatures/signature-request.entity";
import { toSignatureItem } from "./signature-dto";

export const OPTIONS = preflight;

const querySchema = z.object({
  status: z.enum(SIGNATURE_REQUEST_STATUSES).optional(),
  q: z.string().trim().optional(),
});

/**
 * GET /api/v1/signatures?status=DRAFT|SENT|SIGNED|REFUSED|CANCELED&q=&page=&pageSize=
 * → {items:[{id, name, status, source, signerCount, signedCount,
 * document{…, ownerType, ownerId}|null, deadlineAt, sentAt, signedAt,
 * createdAt, updatedAt}], total, page, pageSize}, newest first. The Next screen groups by status with drafts first
 * (the issuer's work queue). Read-only: sending/canceling stays in the Next UI.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const { status, q } = parseQuery(querySchema, {
    status: url.searchParams.get("status") || undefined,
    q: url.searchParams.get("q") || undefined,
  });

  const requests = (
    await container.signatureRequests.list(status ? { status: [status] } : {})
  ).filter((r) => matchesSearch(q, r.name, ...r.signers.map((s) => s.name)));
  // Documents only for the page shown.
  const page = pageOf(requests, url);
  const docs = await container.documents.byIds([
    ...new Set(page.items.map((r) => r.documentId)),
  ]);
  const docById = new Map(docs.map((d) => [d.id, d]));

  return NextResponse.json({
    ...page,
    items: page.items.map((r) => toSignatureItem(r, docById.get(r.documentId))),
  });
});
