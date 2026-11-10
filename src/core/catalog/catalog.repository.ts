import type { CatalogFleet, CatalogItem } from "./catalog.entity";
import type { CatalogItemData, CatalogVariantData } from "./catalog.dto";

export interface CatalogRepository {
  /** All items, in the display order (sortOrder, then brand/model/year). */
  list(): Promise<CatalogItem[]>;
  findById(id: string): Promise<CatalogItem | null>;
  findByModelYear(modelId: string, year: number): Promise<CatalogItem | null>;
  create(data: CatalogItemData & { companyId: string | null }): Promise<CatalogItem>;
  update(id: string, data: CatalogItemData): Promise<CatalogItem>;
  setImage(
    id: string,
    image: { key: string; contentType: string } | null,
  ): Promise<CatalogItem>;
  delete(id: string): Promise<void>;
  addVariant(itemId: string, data: CatalogVariantData): Promise<void>;
  updateVariant(variantId: string, data: CatalogVariantData): Promise<void>;
  setVariantImage(
    variantId: string,
    image: { key: string; contentType: string } | null,
  ): Promise<void>;
  deleteVariant(variantId: string): Promise<void>;
  /** Makes this colour the item's cover (and only this one). */
  setDefaultVariant(itemId: string, variantId: string): Promise<void>;
  /** The fleet grouped by model + year (units, available, colours). */
  fleet(): Promise<CatalogFleet[]>;
}
