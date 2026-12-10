import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readVariantBody, toCatalogItemDto } from "../../../catalog-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string; variantId: string }> };

/** PATCH /api/v1/catalog/:id/variants/:variantId {color, swatch?, imageUrl?} → the item. */
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id, variantId } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const item = await container.catalog.updateVariant(id, variantId, readVariantBody(body));
  return NextResponse.json(toCatalogItemDto(item));
});

/** DELETE /api/v1/catalog/:id/variants/:variantId → the item (the next colour may become the cover). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id, variantId } = await params;
  return NextResponse.json(toCatalogItemDto(await container.catalog.deleteVariant(id, variantId)));
});
