import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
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
import { signatureDetailById } from "./signature-write";
import { parseOwnerType } from "../documents/document-write";

export const OPTIONS = preflight;

const querySchema = z.object({
  status: z.enum(SIGNATURE_REQUEST_STATUSES).optional(),
  q: z.string().trim().optional(),
});

/**
 * GET /api/v1/signatures?status=DRAFT|SENDING|SENT|SIGNED|REFUSED|CANCELED&q=&ownerType=&ownerId=&page=&pageSize=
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

  // `?ownerType=&ownerId=`: only the requests over that owner's PDFs (the
  // customer's and the rental's "Assinaturas" sections).
  const ownerType = url.searchParams.get("ownerType");
  const ownerId = url.searchParams.get("ownerId");
  const base = ownerType && ownerId
    ? await container.signatureRequests.listByOwner(parseOwnerType(ownerType), ownerId)
    : await container.signatureRequests.list(status ? { status: [status] } : {});
  const requests = base.filter(
    (r) =>
      (!status || r.status === status) &&
      matchesSearch(q, r.name, ...r.signers.map((s) => s.name)),
  );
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

/**
 * POST /api/v1/signatures {documentId (a PDF already attached), name} → 201
 * detail (DRAFT). Makes a PDF signable; then configure (PUT), set signers (PUT
 * .../signers) and send (POST .../send). A document with a live request → 409.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const request = await container.signatureRequests.createForDocument({
    documentId: String(body.documentId ?? ""),
    name: String(body.name ?? ""),
    createdByUserId: staff.id,
  });
  // "Revisei os termos" on the send dialog: who and when.
  if (body.reviewed === true) await container.signatureRequests.markReviewed(request.id, staff.id);
  return NextResponse.json(await signatureDetailById(request.id), { status: 201 });
});
