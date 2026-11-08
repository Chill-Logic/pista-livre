import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { filesOf, ownOpenRental, readForm } from "../../../me-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/rentals/:id/maintenances — multipart/form-data: `description`,
 * `cost` (what the customer paid), `performedAt?` (YYYY-MM-DD, default today)
 * and the receipt(s) as repeatable `files` (≥ 1, required — same as the
 * portal; they go under "Recibo"). One request: a maintenance without its
 * receipt can't be refunded. → 201 {id}. Closed rental → 409. A refund is then
 * POST /me/reimbursements with `maintenanceId` (amount locked to the cost).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    const rental = await ownOpenRental(id, customer.id);
    const form = await readForm(req);

    const description = String(form.get("description") ?? "").trim();
    const cost = Number(form.get("cost") ?? 0);
    const performedAtRaw = String(form.get("performedAt") ?? "").trim();
    const files = filesOf(form, "files");
    if (!description) {
      throw new ValidationError("Descreva a manutenção", { description: "Descreva a manutenção" });
    }
    if (!Number.isFinite(cost) || cost <= 0) {
      throw new ValidationError("Informe o valor pago", { cost: "Informe o valor pago" });
    }
    if (!files.length) {
      const message = "Anexe o recibo/comprovante da manutenção";
      throw new ValidationError(message, { files: message });
    }

    const maintenance = await container.maintenances.create({
      vehicleId: rental.vehicle.id,
      rentalId: id,
      type: "CORRECTIVE",
      performedAt: performedAtRaw ? new Date(performedAtRaw) : new Date(),
      services: [],
      cost,
      description,
      performedByCustomerId: customer.id,
    });

    const categories = await container.documentCategories.listForOwner("MAINTENANCE");
    const receiptCat = categories.find((c) => c.slug === "recibo") ?? categories[0];
    for (const file of files) {
      await container.documents.attach({
        ownerType: "MAINTENANCE",
        ownerId: maintenance.id,
        categoryId: receiptCat?.id,
        filename: file.name,
        contentType: file.type,
        body: Buffer.from(await file.arrayBuffer()),
        uploadedByCustomerId: customer.id,
      });
    }
    return NextResponse.json({ id: maintenance.id }, { status: 201 });
  },
);
