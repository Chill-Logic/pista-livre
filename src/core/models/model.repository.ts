import type { Model } from "./model.entity";

export interface ModelRepository {
  listAll(): Promise<Model[]>;
  /** Find a model by brand + (slugified) name, creating it if absent. */
  findOrCreate(brandId: string, name: string): Promise<Model>;
}
