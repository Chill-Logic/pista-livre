import { NextResponse } from "next/server";
import { isVisibleDay } from "@/core/partners/partner-visibility";
import { prisma } from "@/infra/db/prisma";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { ownVehicle, partnerScope, visibleRentals } from "../../partner-portal";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ vehicleId: string }> };

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * GET /api/v1/partner/vehicles/:vehicleId → {vehicle{id, plate, label, year,
 * color, status}, windows[{from, to}], rentals[{id, code, status, customerName,
 * startDate, endDate, visibleFrom, visibleTo, rate, ratePeriod}],
 * maintenances[{id, performedAt, type, services, mileage, cost, provider}],
 * inspections[{id, createdAt, type, mileage}]}. Only what happened while the
 * motorcycle was the partner's; 404 for any other motorcycle.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { vehicleId } = await params;
  const scope = await partnerScope(session.id, session.preview);
  ownVehicle(scope, vehicleId);
  const windows = scope.windows.filter((w) => w.vehicleId === vehicleId);
  const [vehicle, rentals, maintenances, inspections] = await Promise.all([
    prisma.vehicle.findUniqueOrThrow({
      where: { id: vehicleId },
      select: { id: true, plate: true, year: true, color: true, status: true, model: { select: { name: true, brand: { select: { name: true } } } } },
    }),
    visibleRentals(windows, [vehicleId]),
    prisma.maintenance.findMany({ where: { vehicleId }, orderBy: { performedAt: "desc" } }),
    prisma.inspection.findMany({ where: { vehicleId }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, type: true, mileage: true } }),
  ]);
  const open = windows.some((w) => w.to === null);
  return NextResponse.json({
    vehicle: {
      id: vehicle.id,
      plate: vehicle.plate,
      label: `${vehicle.model.brand.name} ${vehicle.model.name} ${vehicle.year}`,
      year: vehicle.year,
      color: vehicle.color,
      // Out of the contract: today's state is no longer the partner's business.
      status: open ? vehicle.status : null,
    },
    windows: windows.map((w) => ({ from: w.from, to: w.to })),
    rentals,
    maintenances: maintenances
      .filter((m) => isVisibleDay(windows, vehicleId, day(m.performedAt)))
      .map((m) => ({
        id: m.id,
        performedAt: day(m.performedAt),
        type: m.type,
        services: m.services,
        mileage: m.mileage,
        cost: m.cost?.toNumber() ?? null,
        provider: m.provider,
      })),
    inspections: inspections
      .filter((i) => isVisibleDay(windows, vehicleId, day(i.createdAt)))
      .map((i) => ({ id: i.id, createdAt: i.createdAt, type: i.type, mileage: i.mileage })),
  });
});
