import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { readInspectionForm } from "./inspection-write";
import { readForm } from "../me/me-write";
import {
  apiRoute,
  matchesSearch,
  pageOf,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/inspections?page=&pageSize=&q=&type=<FULL|KM>&performedBy=<LESSOR|LESSEE>&vehicleId=&rentalId=
 * Newest first. `q` matches plate, vehicle and rental code.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() || undefined;
  const type = url.searchParams.get("type") || undefined;
  const performedBy = url.searchParams.get("performedBy") || undefined;
  const vehicleId = url.searchParams.get("vehicleId") || undefined;
  const rentalId = url.searchParams.get("rentalId") || undefined;

  const all = (await container.inspections.listAll())
    .filter(
      (i) =>
        (!type || i.type === type) &&
        (!performedBy || i.performedBy === performedBy) &&
        (!vehicleId || i.vehicleId === vehicleId) &&
        (!rentalId || i.rentalId === rentalId) &&
        matchesSearch(q, i.plate, i.vehicleLabel, i.rentalCode),
    )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const page = pageOf(all, url);
  // Who did it, for the page shown only ("Agente · Fulano" / the lessee).
  const userIds = [...new Set(page.items.map((i) => i.performedByUserId).filter((v): v is string => !!v))];
  const customerIds = [...new Set(page.items.map((i) => i.performedByCustomerId).filter((v): v is string => !!v))];
  const [users, customers] = await Promise.all([
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
    customerIds.length
      ? prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })
      : [],
  ]);
  const nameOf = new Map([...users, ...customers].map((x) => [x.id, x.name]));
  return NextResponse.json({
    ...page,
    items: page.items.map((i) => ({
      id: i.id,
      type: i.type,
      performedBy: i.performedBy,
      performedByName:
        nameOf.get(i.performedByCustomerId ?? "") ?? nameOf.get(i.performedByUserId ?? "") ?? null,
      mileage: i.mileage,
      photos: i.attachments,
      createdAt: i.createdAt,
      vehicle: { id: i.vehicleId, plate: i.plate, label: i.vehicleLabel },
      rental: i.rentalId ? { id: i.rentalId, code: i.rentalCode } : null,
    })),
  });
});

/**
 * POST /api/v1/inspections — multipart: `vehicleId`, `rentalId?` (must be a
 * rental OF that vehicle), `performedBy` (LESSOR = the staff, recorded as
 * the author | LESSEE = done by the lessee, recorded under the rental's
 * customer), `type` (FULL|KM), `mileage`, `notes?`, `photo_<key>`,
 * `check_<key>` (requirements: GET /inspection-requirements, by the vehicle's
 * type). ALL in one request. → 201 {id}. Missing required photo → 422.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const form = await readForm(req);
  const vehicleId = String(form.get("vehicleId") ?? "");
  await container.vehicles.getById(vehicleId).catch(() => {
    throw new ValidationError("Dados inválidos", { vehicleId: "Veículo não encontrado" });
  });
  const rentalId = String(form.get("rentalId") ?? "").trim() || null;
  const rental = rentalId ? await container.rentals.getById(rentalId).catch(() => null) : null;
  if (rentalId && (!rental || rental.vehicle.id !== vehicleId)) {
    throw new ValidationError("Dados inválidos", { rentalId: "Locação não é deste veículo" });
  }
  const performedBy = String(form.get("performedBy") || "LESSOR").toUpperCase();
  if (performedBy !== "LESSOR" && performedBy !== "LESSEE") {
    throw new ValidationError("Dados inválidos", { performedBy: "Informe quem realizou" });
  }
  const { type, mileage, notes, photos, checks } = await readInspectionForm(form, vehicleId);
  const inspection = await container.inspections.create({
    vehicleId,
    rentalId,
    type,
    performedBy,
    performedByUserId: performedBy === "LESSOR" ? staff.id : null,
    performedByCustomerId: performedBy === "LESSEE" ? (rental?.customer.id ?? null) : null,
    mileage,
    notes,
    photos,
    checks,
  });
  return NextResponse.json({ id: inspection.id }, { status: 201 });
});
