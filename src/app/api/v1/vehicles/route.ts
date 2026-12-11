import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { listVehiclesSchema } from "@/core/vehicles/vehicle.dto";
import { container } from "@/infra/container";
import { withOwnership } from "./vehicle-ownership";
import {
  apiRoute,
  pageParams,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
import {
  activeRentalsByVehicle,
  currentMileageOf,
  reportedMileageByVehicle,
  toVehicleDto,
} from "./vehicle-dto";

export const OPTIONS = preflight;

/**
 * `status` as the SPA means it: RENTED = has an ACTIVE rental; AVAILABLE =
 * AVAILABLE and no active rental (the column may lag behind the rental).
 */
function statusFilter(status: string | null) {
  if (status === "RENTED") return { rented: true };
  if (status === "AVAILABLE") return { status, rented: false };
  return { status: status || undefined };
}

/**
 * GET /api/v1/vehicles?page=&pageSize=&q=&type=<slug>&status=<STATUS>&owner=company|<partnerId>
 * Each item carries `titleHolder` and `owner` ({partnerId, name} | null = the company).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const page = await container.vehicles.list(
    parseQuery(
      listVehiclesSchema,
      {
        ...pageParams(url),
        typeSlug: url.searchParams.get("type") || undefined,
        owner: url.searchParams.get("owner") || undefined,
        ...statusFilter(url.searchParams.get("status")),
      },
      { typeSlug: "type" },
    ),
  );

  // km is two indexed lookups per vehicle (pageSize ≤ 100); rentals are one query.
  const ids = page.items.map((v) => v.id);
  const [mileages, rentals] = await Promise.all([
    Promise.all(ids.map(currentMileageOf)),
    activeRentalsByVehicle(ids),
  ]);
  const reported = await reportedMileageByVehicle(ids, new Map(ids.map((id, i) => [id, mileages[i]])));

  return NextResponse.json({
    items: page.items.map((vehicle, i) => ({
      ...toVehicleDto(vehicle),
      currentMileage: mileages[i],
      reportedMileage: reported.get(vehicle.id) ?? null,
      activeRental: rentals.get(vehicle.id) ?? null,
    })),
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
  });
});

/**
 * POST /api/v1/vehicles {plate, brand, model, year, categoryId, color?,
 * chassis, renavam, mileage?} → 201 + the vehicle. Brand and
 * model are names (find-or-create by slug), as in the gestão form.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = await readJsonBody<never>(req); // the service validates it (zod)
  const vehicle = await container.vehicles.create(await withOwnership(body));
  return NextResponse.json(toVehicleDto(vehicle), { status: 201 });
});
