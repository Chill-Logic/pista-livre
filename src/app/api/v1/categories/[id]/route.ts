import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toCategoryDto } from "../category-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/v1/categories/:id {name} → the category (its vehicles stay in it). */
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const body = await readJsonBody(req);
  const category = await container.categories.rename(id, body);
  return NextResponse.json(toCategoryDto(category));
});

/** DELETE /api/v1/categories/:id → 204; with vehicles in it → 409. */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.categories.delete(id);
  return new Response(null, { status: 204 });
});
