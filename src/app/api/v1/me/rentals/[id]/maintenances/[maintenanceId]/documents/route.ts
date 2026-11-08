import { NextResponse } from "next/server";
import { NotFoundError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { fileFrom } from "@/app/api/v1/documents/document-write";
import { ownOpenRental, readForm } from "../../../../../me-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/rentals/:id/maintenances/:maintenanceId/documents —
 * multipart: `categoryId` (GET /me/document-categories?ownerType=MAINTENANCE)
 * + `file`. ONE file per request. Only on a maintenance the customer
 * registered himself on this rental (else 404). Closed rental → 409. → 201 doc.
 */
export const POST = apiRoute<{ params: Promise<{ id: string; maintenanceId: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id, maintenanceId } = await params;
    await ownOpenRental(id, customer.id);
    const maintenance = await container.maintenances.getById(maintenanceId).catch(() => null);
    if (
      !maintenance ||
      maintenance.rentalId !== id ||
      maintenance.performedByCustomerId !== customer.id
    ) {
      throw new NotFoundError("Maintenance", maintenanceId);
    }
    const form = await readForm(req);
    const categoryId = String(form.get("categoryId") ?? "");
    const categories = await container.documentCategories.listForOwner("MAINTENANCE");
    if (!categories.some((c) => c.id === categoryId)) {
      throw new ValidationError("Selecione o tipo do documento", {
        categoryId: "Selecione o tipo do documento",
      });
    }
    const file = fileFrom(form.get("file"));
    if (!file) throw new ValidationError("Dados inválidos", { file: "Selecione um arquivo" });

    const doc = await container.documents.attach({
      ownerType: "MAINTENANCE",
      ownerId: maintenanceId,
      categoryId,
      filename: file.name,
      contentType: file.type,
      body: Buffer.from(await file.arrayBuffer()),
      uploadedByCustomerId: customer.id,
    });
    return NextResponse.json(toDocumentDto(doc), { status: 201 });
  },
);
