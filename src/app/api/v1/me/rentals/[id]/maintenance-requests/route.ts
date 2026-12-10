import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { fileFrom } from "@/app/api/v1/documents/document-write";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { attachOdometerPhoto, attachPhotos, checkOdometerPhoto, readKind, readMileage } from "@/lib/maintenance-requests/link";
import { ownRental } from "../../../me-dto";
import { filesOf, ownOpenRental, readForm } from "../../../me-write";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/me/rentals/:id/maintenance-requests → {items}: the customer's
 * requests on this rental, open first. No staff notes beyond the dismissal
 * reason and whether it became a maintenance.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const customer = await requireBearerCustomer(req);
  const { id } = await params;
  await ownRental(id, customer.id); // 404 if not his
  const views = await container.maintenanceRequests.list({ rentalId: id, customerId: customer.id });
  const docs = views.length
    ? await container.documents.listByOwnerIds("MAINTENANCE_REQUEST", views.map((v) => v.id))
    : [];
  return NextResponse.json({
    items: views.map((v) => ({
      id: v.id,
      status: v.status,
      kind: v.kind,
      description: v.description,
      mileage: v.mileage,
      createdAt: v.createdAt,
      resolvedAt: v.resolvedAt,
      resolutionNote: v.status === "DISMISSED" ? v.resolutionNote : null,
      becameMaintenance: v.maintenance
        ? {
            performedAt: v.maintenance.performedAt,
            paidByCustomer: v.maintenance.paidByCustomer,
            reimbursementStatus: v.maintenance.reimbursement?.status ?? null,
          }
        : null,
      documents: docs.filter((d) => d.ownerId === v.id).map(toDocumentDto),
    })),
  });
});

/**
 * POST /api/v1/me/rentals/:id/maintenance-requests — multipart: kind
 * (PREVENTIVE = revisão por km | CORRECTIVE = quebrou/deu problema; REQUIRED
 * since 05/12/2026), description
 * ("preciso trocar o óleo"), mileage (km do painel) and odometerPhoto
 * (REQUIRED, both), photos (repeatable, optional) → 201 {id}. The team is
 * told (bell + push). Closed rental → 409.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const customer = await requireBearerCustomer(req);
  const { id } = await params;
  const rental = await ownOpenRental(id, customer.id);
  const form = await readForm(req);
  const photo = fileFrom(form.get("odometerPhoto"));
  const mileage = readMileage(form.get("mileage"));
  const kind = readKind(form.get("kind"));
  const fields: Record<string, string> = {};
  if (!kind) fields.kind = "Escolha se é preventiva ou corretiva";
  if (!String(form.get("description") ?? "").trim()) fields.description = "Diga o que precisa ser feito";
  if (!Number.isInteger(mileage) || mileage <= 0) fields.mileage = "Informe o km que está no painel";
  const photoError = checkOdometerPhoto(photo);
  if (photoError) fields.odometerPhoto = photoError;
  if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);

  const created = await container.maintenanceRequests.create({
    vehicleId: rental.vehicle.id,
    rentalId: id,
    origin: "CUSTOMER",
    kind,
    description: String(form.get("description") ?? ""),
    mileage,
    requestedByCustomerId: customer.id,
  });
  await attachOdometerPhoto(
    created,
    { filename: photo!.name, contentType: photo!.type, body: Buffer.from(await photo!.arrayBuffer()) },
    customer.id,
  );
  await attachPhotos(created.id, filesOf(form, "photos"), customer.id);
  // Request and photos stored: the team is told now.
  await container.maintenanceRequests.submit(created.id);
  return NextResponse.json({ id: created.id }, { status: 201 });
});
