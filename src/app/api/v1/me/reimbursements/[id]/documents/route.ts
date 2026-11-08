import { NextResponse } from "next/server";
import { ConflictError, NotFoundError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { fileFrom } from "@/app/api/v1/documents/document-write";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { readForm } from "../../../me-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/reimbursements/:id/documents — multipart: `file` +
 * `categoryId?` (GET /me/document-categories?ownerType=REIMBURSEMENT; default
 * "Recibo"). ONE file per request. Only the customer's own request, while it's
 * PENDING (under review) — after that it's the staff's record (409). → 201 doc.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    const request = await container.reimbursements.getById(id);
    if (!request || request.customerId !== customer.id) {
      throw new NotFoundError("Reimbursement", id);
    }
    if (request.status !== "PENDING") {
      throw new ConflictError("Este pedido já foi analisado — faça um novo pedido");
    }
    const form = await readForm(req);
    const file = fileFrom(form.get("file"));
    if (!file) throw new ValidationError("Dados inválidos", { file: "Selecione um arquivo" });

    const categories = await container.documentCategories.listForOwner("REIMBURSEMENT");
    const wanted = String(form.get("categoryId") ?? "");
    const category = wanted
      ? categories.find((c) => c.id === wanted)
      : (categories.find((c) => c.slug === "recibo") ?? categories[0]);
    if (wanted && !category) {
      throw new ValidationError("Dados inválidos", { categoryId: "Tipo de documento inválido" });
    }

    const doc = await container.documents.attach({
      ownerType: "REIMBURSEMENT",
      ownerId: id,
      categoryId: category?.id,
      filename: file.name,
      contentType: file.type,
      body: Buffer.from(await file.arrayBuffer()),
      uploadedByCustomerId: customer.id,
    });
    return NextResponse.json(toDocumentDto(doc), { status: 201 });
  },
);
