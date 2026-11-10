import { env } from "@/infra/config/env";
import type { CatalogItemInput } from "@/core/catalog/catalog.dto";
import type { CatalogFleet, CatalogItem } from "@/core/catalog/catalog.entity";

/** Where the picture is shown from: the upload (public route) or the link. */
export function catalogImageSrc(item: CatalogItem): string | null {
  if (item.imageKey) {
    // `v` changes with every new upload, so a cached old picture never sticks.
    return `${env.APP_URL}/api/v1/public/catalog/${item.id}/image?v=${item.updatedAt.getTime()}`;
  }
  return item.imageUrl;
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
    imageSrc: catalogImageSrc(item),
    imageSource: item.imageKey ? "upload" : item.imageUrl ? "link" : null,
    imageUrl: item.imageUrl,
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
    year: body.year as number,
    description: body.description == null ? null : String(body.description),
    imageUrl: body.imageUrl == null ? null : String(body.imageUrl),
    active: typeof body.active === "boolean" ? body.active : true,
    sortOrder: body.sortOrder == null ? 0 : Number(body.sortOrder),
  };
}
