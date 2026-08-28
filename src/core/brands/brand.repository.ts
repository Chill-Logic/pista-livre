import type { Brand } from "./brand.entity";

export interface BrandRepository {
  listAll(): Promise<Brand[]>;
  /** Find a brand by its (slugified) name, creating it if absent. */
  findOrCreate(name: string): Promise<Brand>;
}
