import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readVariantBody, toCatalogItemDto } from "../../catalog-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/catalog/:id/variants {color, swatch? (#rrggbb), imageUrl?
 * (https)} → 201 + the item. The first colour becomes the cover.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const item = await container.catalog.addVariant(id, readVariantBody(body));
  return NextResponse.json(toCatalogItemDto(item), { status: 201 });
});
