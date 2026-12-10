import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toCategoryDto } from "./category-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/categories → [{id, name, slug, type{id, name, slug},
 * vehicleCount}], by type then name (Frota › Categorias).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const categories = await container.categories.listWithUsage();
  return NextResponse.json(categories.map(toCategoryDto));
});

/**
 * POST /api/v1/categories {vehicleTypeId, name} → 201 + the category. Same
 * name in the same type → 409 with `fields.name`.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = await readJsonBody(req);
  const category = await container.categories.create(body);
  return NextResponse.json(toCategoryDto(category), { status: 201 });
});
