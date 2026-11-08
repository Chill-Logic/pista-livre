import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { assertOwnerExists, fileFrom, parseOwnerType } from "./document-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/documents (multipart/form-data: ownerType, ownerId,
 * categoryId?, file) → 201 + the document {…, ownerType, ownerId}. ONE file per
 * request (like the gestão's batch upload). Category must belong to the owner
 * type (GET /document-categories?ownerType=). Limits: 15 MB, PDF/images/office.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const form = await req.formData().catch(() => {
    throw new ValidationError("Envie multipart/form-data");
  });
  const ownerType = parseOwnerType(form.get("ownerType"));
  const ownerId = String(form.get("ownerId") ?? "");
  await assertOwnerExists(ownerType, ownerId);
  const file = fileFrom(form.get("file"));
  if (!file) {
    throw new ValidationError("Dados inválidos", { file: "Selecione um arquivo" });
  }

  const doc = await container.documents.attach({
    ownerType,
    ownerId,
    categoryId: String(form.get("categoryId") ?? "") || null,
    filename: file.name,
    contentType: file.type,
    body: Buffer.from(await file.arrayBuffer()),
  });
  return NextResponse.json(
    { ...toDocumentDto(doc), ownerType: doc.ownerType, ownerId: doc.ownerId },
    { status: 201 },
  );
});
