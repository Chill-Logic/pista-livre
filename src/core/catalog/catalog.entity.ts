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
  /** The same model + year in each paint, each with its own picture. */
  variants: CatalogVariant[];
  createdAt: Date;
  updatedAt: Date;
}

/** One colour of a catalogue item (matches the fleet's colour by name). */
export interface CatalogVariant {
  id: string;
  color: string;
  imageKey: string | null;
  imageContentType: string | null;
  imageUrl: string | null;
  /** Swatch next to the name (#rrggbb). */
  swatch: string | null;
  /** The item's cover colour. */
  isDefault: boolean;
  sortOrder: number;
  updatedAt: Date;
}

/** Same colour, whatever the case or spaces ("vermelha" = "Vermelha "). */
export function sameColor(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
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
  /** Per colour: units and how many are available now. */
  colors: { color: string; units: number; available: number }[];
}

/** Picture formats accepted on upload (PNG preferred: transparent background). */
export const CATALOG_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const CATALOG_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** The fleet key of a catalogue item. */
export function catalogKey(modelId: string, year: number): string {
  return `${modelId}:${year}`;
}
