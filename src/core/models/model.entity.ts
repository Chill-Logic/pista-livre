import type { Brand } from "../brands/brand.entity";

/** A vehicle model belonging to a brand (Corolla → Toyota). */
export interface Model {
  id: string;
  name: string;
  slug: string;
  brand: Brand;
}
