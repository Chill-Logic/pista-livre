import { NextResponse } from "next/server";
import { container } from "@/infra/container";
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
