import { NextResponse } from "next/server";
import { MAINTENANCE_REQUEST_STATUSES } from "@/core/maintenance-requests/maintenance-request.entity";
import { NotFoundError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { apiRoute, matchesSearch, preflight, requireBearerStaff } from "@/lib/api-v1";
import { attachOdometerPhoto, attachPhotos, checkOdometerPhoto, readKind, readMileage } from "@/lib/maintenance-requests/link";
import { fileFrom } from "@/app/api/v1/documents/document-write";
import { filesOf, readForm } from "@/app/api/v1/me/me-write";
import { requestDto, requestDtos } from "./request-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/maintenance-requests?status=OPEN|DONE|DISMISSED&kind=PREVENTIVE|CORRECTIVE&vehicleId=&rentalId=&customerId=&q=
 * → {items, openCount}. Open first, then newest. `q` matches plate, vehicle,
 * rental code, customer and the description.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status") || undefined;
  const status = (MAINTENANCE_REQUEST_STATUSES as readonly string[]).includes(statusParam ?? "")
    ? (statusParam as (typeof MAINTENANCE_REQUEST_STATUSES)[number])
    : undefined;
  const q = url.searchParams.get("q")?.trim() || undefined;
  const all = await container.maintenanceRequests.list({
    status,
    kind: readKind(url.searchParams.get("kind")) ?? undefined,
    vehicleId: url.searchParams.get("vehicleId") || undefined,
    rentalId: url.searchParams.get("rentalId") || undefined,
    customerId: url.searchParams.get("customerId") || undefined,
  });
  const items = all.filter((r) =>
    matchesSearch(q, r.vehicle.plate, r.vehicle.label, r.rental?.code, r.customer?.name, r.description),
  );
  return NextResponse.json({
    items: await requestDtos(items),
    openCount: items.filter((r) => r.status === "OPEN").length,
  });
});

/**
 * POST /api/v1/maintenance-requests — multipart: vehicleId, kind
 * (PREVENTIVE|CORRECTIVE, optional for the team), description,
 * services (repeatable, optional), mileage (km do painel) and odometerPhoto
 * (REQUIRED, both), photos (repeatable, optional). Registered by the staff
 * behind the Bearer; tied to the vehicle's running rental, if any → 201 + the
 * request. If the photo can't be stored, the request is undone.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const form = await readForm(req);
  const vehicleId = String(form.get("vehicleId") ?? "");
  const photo = fileFrom(form.get("odometerPhoto"));
  const mileage = readMileage(form.get("mileage"));
  const fields: Record<string, string> = {};
  if (!vehicleId) fields.vehicleId = "Escolha o veículo";
  const photoError = checkOdometerPhoto(photo);
  if (photoError) fields.odometerPhoto = photoError;
  if (!Number.isInteger(mileage) || mileage <= 0) fields.mileage = "Informe o km que está no painel";
  if (!String(form.get("description") ?? "").trim()) fields.description = "Diga o que precisa ser feito";
  if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);
  if (!(await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } }))) {
    throw new NotFoundError("Veículo", vehicleId);
  }

  const created = await container.maintenanceRequests.create({
    vehicleId,
    origin: "STAFF",
    kind: readKind(form.get("kind")),
    description: String(form.get("description") ?? ""),
    services: form.getAll("services").map(String).filter(Boolean),
    mileage,
    requestedByUserId: staff.id,
  });
  await attachOdometerPhoto(
    created,
    { filename: photo!.name, contentType: photo!.type, body: Buffer.from(await photo!.arrayBuffer()) },
    null,
  );
  await attachPhotos(created.id, filesOf(form, "photos"), null);
  await container.maintenanceRequests.submit(created.id);
  return NextResponse.json(await requestDto(created.id), { status: 201 });
});
