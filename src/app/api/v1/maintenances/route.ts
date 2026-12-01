import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { linkRequestToMaintenance, openRequestFor } from "@/lib/maintenance-requests/link";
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
      vehicle: { id: m.vehicleId, plate: m.plate, label: m.vehicleLabel },
      rental: m.rentalId ? { id: m.rentalId, code: m.rentalCode } : null,
    })),
  });
});

/**
 * POST /api/v1/maintenances {vehicleId, rentalId?, type, performedAt
 * (yyyy-mm-dd, retroactive ok), services[], serviceDetails? {CODE: spec},
 * mileage?, cost?, provider?, description?} → 201 + detail. Registered as the
 * staff behind the Bearer. Attachments: POST /documents (ownerType=MAINTENANCE).
 * `maintenanceRequestId` (optional): the request it resolves ("virou
 * manutenção") — same vehicle; it is closed and its km/photos copied in.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const vehicleId = typeof body.vehicleId === "string" ? body.vehicleId : "";
  const rentalId = typeof body.rentalId === "string" && body.rentalId ? body.rentalId : null;
  const fields: Record<string, string> = {};
  if (vehicleId && !(await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } }))) {
    fields.vehicleId = "Veículo não encontrado";
  }
  if (rentalId && !(await prisma.rental.findUnique({ where: { id: rentalId }, select: { id: true } }))) {
    fields.rentalId = "Locação não encontrada";
  }
  if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);
  const requestId = typeof body.maintenanceRequestId === "string" ? body.maintenanceRequestId : null;
  await openRequestFor(requestId, vehicleId);

  const m = await container.maintenances.create({
    ...readMaintenanceBody(body),
    vehicleId,
    rentalId,
    performedByUserId: staff.id,
  } as never);
  if (requestId) await linkRequestToMaintenance(requestId, m.id, staff.id);
  return NextResponse.json(await maintenanceDetail(m.id), { status: 201 });
});
