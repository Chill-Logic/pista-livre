import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readCatalogBody, toCatalogFleetDto, toCatalogItemDto } from "./catalog-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/catalog → {items[CatalogItem + fleet{units, available,
 * colors[{color, units}]}], missing[fleet]} — `missing` = model + year in the
 * fleet with no catalogue item yet.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const { items, missing } = await container.catalog.overview();
  return NextResponse.json({
    items: items.map(({ item, fleet }) => toCatalogItemDto(item, fleet)),
    missing: missing.map(toCatalogFleetDto),
  });
});

/**
 * POST /api/v1/catalog {modelId | brand + model (by name, created when new), year, description?, imageUrl? (https),
 * active? (true), sortOrder? (0)} → 201 + item (409 model + year already in).
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const item = await container.catalog.create(readCatalogBody(body));
  return NextResponse.json(toCatalogItemDto(item), { status: 201 });
});
