import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toCatalogItemDto } from "../../../../catalog-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string; variantId: string }> };

/** POST /api/v1/catalog/:id/variants/:variantId/default → the item (this colour is the cover). */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id, variantId } = await params;
  return NextResponse.json(toCatalogItemDto(await container.catalog.setDefaultVariant(id, variantId)));
});
