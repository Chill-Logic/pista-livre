import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { linkRequestToMaintenance } from "@/lib/maintenance-requests/link";
import { attachMaintenanceOdometer, odometerPhotoError } from "@/lib/maintenances/odometer";
import { fileFrom } from "@/app/api/v1/documents/document-write";
import { filesOf, ownOpenRental, readForm } from "../../../me-write";
import { customerRegisteredPaidBy } from "@/core/maintenances/maintenance-payer";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/rentals/:id/maintenances — multipart/form-data: `description`,
 * `cost` (what the customer paid), `performedAt?` (YYYY-MM-DD, default today),
 * `mileage` + `odometerPhoto` (REQUIRED since 01/12/2026, unless it resolves a
 * request — the request's km and photo count)
 * and the receipt(s) as repeatable `files` (≥ 1, required — same as the
 * portal; they go under "Recibo"). One request: a maintenance without its
 * receipt can't be refunded. `maintenanceRequestId?`: one of HIS open
 * requests on this rental that this maintenance resolves (closed, with the
 * request's km and dashboard photo copied in). → 201 {id}. Closed rental → 409. A refund is then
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
    const requestId = String(form.get("maintenanceRequestId") ?? "").trim() || null;
    let requestMileage: number | null = null;
    if (requestId) {
      const r = await container.maintenanceRequests.getById(requestId).catch(() => null);
      if (!r || r.rentalId !== id || r.customerId !== customer.id) {
        throw new ValidationError("Pedido não encontrado", { maintenanceRequestId: "Pedido não encontrado" });
      }
      if (r.status !== "OPEN") {
        throw new ValidationError("Esse pedido já foi resolvido", { maintenanceRequestId: "Esse pedido já foi resolvido" });
      }
      requestMileage = r.mileage;
    }
    // Km and dashboard photo are required (01/12/2026); the request's count.
    const typed = String(form.get("mileage") ?? "").replace(/\D/g, "");
    const mileage = typed ? Number(typed) : requestMileage;
    const photo = fileFrom(form.get("odometerPhoto"));
    const fields: Record<string, string> = {};
    if (!mileage) fields.mileage = "Informe o km que está no painel";
    const photoError = requestId && !photo ? null : odometerPhotoError(photo);
    if (photoError) fields.odometerPhoto = photoError;
    if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);

    const maintenance = await container.maintenances.create({
      vehicleId: rental.vehicle.id,
      rentalId: id,
      type: "CORRECTIVE",
      performedAt: performedAtRaw ? new Date(performedAtRaw) : new Date(),
      services: [],
      mileage: mileage!,
      cost,
      description,
      performedByCustomerId: customer.id,
      paidBy: customerRegisteredPaidBy(rental.maintenanceRule),
    });
    if (photo) {
      await attachMaintenanceOdometer(
        maintenance.id,
        { filename: photo.name, contentType: photo.type, body: Buffer.from(await photo.arrayBuffer()) },
        customer.id,
      );
    }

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
    if (requestId) {
      await linkRequestToMaintenance(requestId, maintenance.id, null).catch((error) =>
        console.warn(`[portal] pedido ${requestId} não foi ligado:`, (error as Error).message),
      );
    }
    return NextResponse.json({ id: maintenance.id }, { status: 201 });
  },
);
