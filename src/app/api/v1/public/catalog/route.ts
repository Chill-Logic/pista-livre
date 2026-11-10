import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { coverImageSrc, variantImageSrc } from "../../catalog/catalog-dto";
import { guardPublicRate } from "../public-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/public/catalog → {items[{id, brandName, modelName, year,
 * description, coverSrc, variants[{id, color, swatch, isDefault, imageSrc}],
 * units, available}]}: ACTIVE items only, in the catalogue's order.
 */
export const GET = apiRoute(async (req) => {
  guardPublicRate(req, "public:catalog", 120);
  const { items } = await container.catalog.overview();
  const res = NextResponse.json({
    items: items
      .filter(({ item }) => item.active)
      .map(({ item, fleet }) => ({
        id: item.id,
        brandName: item.brandName,
        modelName: item.modelName,
        year: item.year,
        description: item.description,
        coverSrc: coverImageSrc(item),
        variants: item.variants.map((variant) => ({
          id: variant.id,
          color: variant.color,
          swatch: variant.swatch,
          isDefault: variant.isDefault,
          imageSrc: variantImageSrc(item, variant),
        })),
        units: fleet?.units ?? 0,
        available: fleet?.available ?? 0,
      })),
  });
  res.headers.set("Cache-Control", "public, max-age=60");
  return res;
});
