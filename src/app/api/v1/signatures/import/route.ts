import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { signatureDetailById } from "../signature-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/signatures/import {externalId, documents[{externalDocumentId,
 * documentId (our PDF)}]} → 201 {created: [detail]}. Links an envelope that
 * ALREADY exists at the provider, DOCUMENT BY DOCUMENT (each pair becomes one
 * request). Status and signers come from the provider. No pair → 422; the same
 * PDF twice → 422.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const externalId = String(body.externalId ?? "").trim();
  const documents = (Array.isArray(body.documents) ? body.documents : [])
    .map((d) => d as Record<string, unknown>)
    .map((d) => ({
      externalDocumentId: String(d.externalDocumentId ?? ""),
      documentId: String(d.documentId ?? ""),
    }))
    .filter((d) => d.externalDocumentId && d.documentId);
  if (!documents.length) {
    const m = "Escolha o PDF correspondente a ao menos um documento";
    throw new ValidationError(m, { documents: m });
  }
  const chosen = documents.map((d) => d.documentId);
  if (new Set(chosen).size !== chosen.length) {
    const m = "O mesmo PDF foi escolhido mais de uma vez";
    throw new ValidationError(m, { documents: m });
  }
  const created = await container.signatureRequests.importFromProvider({ externalId, documents });
  return NextResponse.json(
    { created: await Promise.all(created.map((r) => signatureDetailById(r.id))) },
    { status: 201 },
  );
});
