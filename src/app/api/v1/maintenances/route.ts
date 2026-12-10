import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { linkRequestToMaintenance, openRequestFor } from "@/lib/maintenance-requests/link";
import { attachMaintenanceOdometer, odometerPhotoError } from "@/lib/maintenances/odometer";
import { fileFrom } from "@/app/api/v1/documents/document-write";
import { maintenanceDetail } from "./maintenance-detail";
import { readMaintenanceBody } from "./maintenance-write";
import {
  apiRoute,
  matchesSearch,
  pageOf,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/maintenances?page=&pageSize=&q=&type=&vehicleId=&rentalId=
 * Newest first (by performedAt). `q` matches plate, vehicle, rental code and
 * workshop.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() || undefined;
  const type = url.searchParams.get("type") || undefined;
  const vehicleId = url.searchParams.get("vehicleId") || undefined;
  const rentalId = url.searchParams.get("rentalId") || undefined;

  const all = (await container.maintenances.listAll()).filter(
    (m) =>
      (!type || m.type === type) &&
      (!vehicleId || m.vehicleId === vehicleId) &&
      (!rentalId || m.rentalId === rentalId) &&
      matchesSearch(q, m.plate, m.vehicleLabel, m.rentalCode, m.provider),
  );

  const page = pageOf(all, url);
  return NextResponse.json({
    ...page,
    items: page.items.map((m) => ({
      id: m.id,
      type: m.type,
      performedAt: m.performedAt,
      services: m.services,
      serviceDetails: m.serviceDetails,
      cost: m.cost,
      mileage: m.mileage,
      provider: m.provider,
      registeredBy: m.performedByCustomerId ? "CUSTOMER" : "STAFF",
      paidBy: m.paidBy,
      vehicle: { id: m.vehicleId, plate: m.plate, label: m.vehicleLabel },
      rental: m.rentalId ? { id: m.rentalId, code: m.rentalCode } : null,
    })),
  });
});

/**
 * POST /api/v1/maintenances {vehicleId, rentalId?, type, performedAt
 * (yyyy-mm-dd, retroactive ok), services[], serviceDetails? {CODE: spec},
 * mileage (REQUIRED), cost?, provider?, description?} → 201 + detail.
 * Registered as the staff behind the Bearer. The dashboard photo is REQUIRED
 * (since 01/12/2026): send multipart with the fields as JSON in `data` and the
 * image in `odometerPhoto` — or JSON with `maintenanceRequestId` (the request
 * it resolves already has the photo, copied in). Other attachments: POST
 * /documents (ownerType=MAINTENANCE).
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const multipart = (req.headers.get("content-type") ?? "").includes("multipart/form-data");
  let body: Record<string, unknown> = {};
  let photo: File | null = null;
  if (multipart) {
    const form = await req.formData().catch(() => {
      throw new ValidationError("Envie multipart/form-data");
    });
    try {
      body = JSON.parse(String(form.get("data") ?? "{}")) as Record<string, unknown>;
    } catch {
      throw new ValidationError("Dados inválidos");
    }
    photo = fileFrom(form.get("odometerPhoto"));
  } else {
    body = (await readJsonBody(req)) as Record<string, unknown>;
  }
  const vehicleId = typeof body.vehicleId === "string" ? body.vehicleId : "";
  const rentalId = typeof body.rentalId === "string" && body.rentalId ? body.rentalId : null;
  const requestId = typeof body.maintenanceRequestId === "string" && body.maintenanceRequestId ? body.maintenanceRequestId : null;
  const fields: Record<string, string> = {};
  if (vehicleId && !(await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } }))) {
    fields.vehicleId = "Veículo não encontrado";
  }
  if (rentalId && !(await prisma.rental.findUnique({ where: { id: rentalId }, select: { id: true } }))) {
    fields.rentalId = "Locação não encontrada";
  }
  // The request's own photo counts (it is copied into the maintenance).
  const photoError = requestId && !photo ? null : odometerPhotoError(photo);
  if (photoError) fields.odometerPhoto = photoError;
  if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);
  await openRequestFor(requestId, vehicleId);

  const m = await container.maintenances.create({
    ...readMaintenanceBody(body),
    vehicleId,
    rentalId,
    performedByUserId: staff.id,
  } as never);
  if (photo) {
    await attachMaintenanceOdometer(
      m.id,
      { filename: photo.name, contentType: photo.type, body: Buffer.from(await photo.arrayBuffer()) },
      null,
    );
  }
  if (requestId) await linkRequestToMaintenance(requestId, m.id, staff.id);
  return NextResponse.json(await maintenanceDetail(m.id), { status: 201 });
});
