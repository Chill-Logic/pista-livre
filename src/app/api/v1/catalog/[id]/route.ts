import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readCatalogBody, toCatalogItemDto } from "../catalog-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/v1/catalog/:id (same body as the POST, whole) → the item. */
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const item = await container.catalog.update(id, readCatalogBody(body));
  return NextResponse.json(toCatalogItemDto(item));
});

/** DELETE /api/v1/catalog/:id → 204 (the uploaded picture goes with it). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.catalog.delete(id);
  return new Response(null, { status: 204 });
});
