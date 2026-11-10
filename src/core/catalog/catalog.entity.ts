/**
 * A model + year as a product of the catalogue (not a unit of the fleet): the
 * picture and the text a customer would see. Colours and how many units exist
 * come from the fleet (`CatalogFleet`), never typed twice.
 */
export interface CatalogItem {
  id: string;
  companyId: string | null;
  modelId: string;
  brandName: string;
  modelName: string;
  year: number;
  description: string | null;
  /** Uploaded picture in the storage (wins over `imageUrl`). */
  imageKey: string | null;
  imageContentType: string | null;
  /** Link to a picture elsewhere (https). */
  imageUrl: string | null;
  active: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

/** What the fleet has of one model + year: units, available ones, colours. */
export interface CatalogFleet {
  modelId: string;
  brandName: string;
  modelName: string;
  year: number;
  vehicleType: string | null;
  units: number;
  available: number;
  colors: { color: string; units: number }[];
}

/** Picture formats accepted on upload (PNG preferred: transparent background). */
export const CATALOG_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const CATALOG_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** The fleet key of a catalogue item. */
export function catalogKey(modelId: string, year: number): string {
  return `${modelId}:${year}`;
}
