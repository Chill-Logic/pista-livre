import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** GET /api/v1/vehicle-types → [{id, name, slug}] (filter options). */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const types = await container.vehicleTypes.list();
  return NextResponse.json(
    types.map(({ id, name, slug }) => ({ id, name, slug })),
  );
});
