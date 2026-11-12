import { env } from "@/infra/config/env";
import type { CatalogItemInput } from "@/core/catalog/catalog.dto";
import { sameColor, type CatalogFleet, type CatalogItem, type CatalogVariant } from "@/core/catalog/catalog.entity";
import type { CatalogVariantInput } from "@/core/catalog/catalog.dto";

/** Where the picture is shown from: the upload (public route) or the link. */
export function catalogImageSrc(item: CatalogItem): string | null {
  if (item.imageKey) {
    // `v` changes with every new upload, so a cached old picture never sticks.
    return `${env.APP_URL}/api/v1/public/catalog/${item.id}/image?v=${item.updatedAt.getTime()}`;
  }
  return item.imageUrl;
}

export function variantImageSrc(item: CatalogItem, variant: CatalogVariant): string | null {
  if (variant.imageKey) {
    return `${env.APP_URL}/api/v1/public/catalog/${item.id}/variants/${variant.id}/image?v=${variant.updatedAt.getTime()}`;
  }
  return variant.imageUrl;
}

/** The cover: the default colour's picture, else the item's, else any colour's. */
export function coverImageSrc(item: CatalogItem): string | null {
  const byDefault = item.variants.find((v) => v.isDefault);
  const fromDefault = byDefault ? variantImageSrc(item, byDefault) : null;
  if (fromDefault) return fromDefault;
  const own = catalogImageSrc(item);
  if (own) return own;
  for (const variant of item.variants) {
    const src = variantImageSrc(item, variant);
    if (src) return src;
  }
  return null;
}

export function toCatalogFleetDto(fleet: CatalogFleet) {
  return {
    modelId: fleet.modelId,
    brandName: fleet.brandName,
    modelName: fleet.modelName,
    year: fleet.year,
    vehicleType: fleet.vehicleType,
    units: fleet.units,
    available: fleet.available,
    colors: fleet.colors,
  };
}

export function toCatalogItemDto(item: CatalogItem, fleet: CatalogFleet | null = null) {
  return {
    id: item.id,
    modelId: item.modelId,
    brandName: item.brandName,
    modelName: item.modelName,
    year: item.year,
    description: item.description,
    /** The item's own picture (used when it has no colours). */
    imageSrc: catalogImageSrc(item),
    imageSource: item.imageKey ? "upload" : item.imageUrl ? "link" : null,
    imageUrl: item.imageUrl,
    coverSrc: coverImageSrc(item),
    variants: item.variants.map((variant) => ({
      id: variant.id,
      color: variant.color,
      swatch: variant.swatch,
      isDefault: variant.isDefault,
      imageSrc: variantImageSrc(item, variant),
      imageSource: variant.imageKey ? "upload" : variant.imageUrl ? "link" : null,
      imageUrl: variant.imageUrl,
      /** Units of the fleet in this colour (by name), and how many are available. */
      units: fleet?.colors.find((c) => sameColor(c.color, variant.color))?.units ?? 0,
      available: fleet?.colors.find((c) => sameColor(c.color, variant.color))?.available ?? 0,
    })),
    active: item.active,
    sortOrder: item.sortOrder,
    fleet: fleet ? toCatalogFleetDto(fleet) : null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

/** JSON body → the core input. */
export function readCatalogBody(body: Record<string, unknown>): CatalogItemInput {
  return {
    modelId: body.modelId == null ? "" : String(body.modelId),
    // Or brand + model by name (a new one is created with the item).
    brand: body.brand == null ? "" : String(body.brand),
    model: body.model == null ? "" : String(body.model),
    year: body.year as number,
    description: body.description == null ? null : String(body.description),
    imageUrl: body.imageUrl == null ? null : String(body.imageUrl),
    active: typeof body.active === "boolean" ? body.active : true,
    sortOrder: body.sortOrder == null ? 0 : Number(body.sortOrder),
  };
}

/** JSON body → a colour's input. */
export function readVariantBody(body: Record<string, unknown>): CatalogVariantInput {
  return {
    color: body.color == null ? "" : String(body.color),
    swatch: body.swatch == null ? null : String(body.swatch),
    imageUrl: body.imageUrl == null ? null : String(body.imageUrl),
  };
}
