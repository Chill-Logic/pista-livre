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
  return NextResponse.json({
    ...page,
    items: page.items.map((i) => ({
      id: i.id,
      type: i.type,
      performedBy: i.performedBy,
      mileage: i.mileage,
      photos: i.attachments,
      createdAt: i.createdAt,
      vehicle: { id: i.vehicleId, plate: i.plate, label: i.vehicleLabel },
      rental: i.rentalId ? { id: i.rentalId, code: i.rentalCode } : null,
    })),
  });
});
