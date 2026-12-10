import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { assertNotInSignature, fileFrom } from "../document-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/documents/:id → {...Documento, ownerType, ownerId}. One file
 * by id (staff): the page a link from the AI opens ("Ver" / "Baixar").
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const doc = await container.documents.findById(id);
    if (!doc) throw new NotFoundError("Document", id);
    return NextResponse.json({ ...toDocumentDto(doc), ownerType: doc.ownerType, ownerId: doc.ownerId });
  },
);

/**
 * PATCH /api/v1/documents/:id — JSON {categoryId?, filename?} to re-categorise /
 * rename, or multipart (categoryId?, filename?, file?) to also replace the
 * bytes. Omitted = keep; `categoryId: null` = "Sem categoria". Replacing the
 * file of a document under signature → 409.
 */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const isMultipart = (req.headers.get("content-type") ?? "").includes("multipart/");

    let categoryId: string | null | undefined;
    let filename: string | undefined;
    let file: File | null = null;
    if (isMultipart) {
      const form = await req.formData();
      if (form.has("categoryId")) categoryId = String(form.get("categoryId")) || null;
      if (form.has("filename")) filename = String(form.get("filename"));
      file = fileFrom(form.get("file"));
    } else {
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      if ("categoryId" in body) categoryId = body.categoryId ? String(body.categoryId) : null;
      if (typeof body.filename === "string") filename = body.filename;
    }

    if (file) await assertNotInSignature([id]);
    const doc = await container.documents.update(id, {
      categoryId,
      filename,
      file: file
        ? {
            filename: file.name,
            contentType: file.type,
            body: Buffer.from(await file.arrayBuffer()),
          }
        : undefined,
    });
    return NextResponse.json({
      ...toDocumentDto(doc),
      ownerType: doc.ownerType,
      ownerId: doc.ownerId,
    });
  },
);

/** DELETE /api/v1/documents/:id → 204 (bank + bucket). Under signature → 409. */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await assertNotInSignature([id]);
    await container.documents.delete(id); // 404 if missing
    return new Response(null, { status: 204 });
  },
);
