import type { Category } from "./category.entity";

export interface CategoryData {
  vehicleTypeId: string;
  name: string;
  slug: string;
}

export interface CategoryRepository {
  findById(id: string): Promise<Category | null>;
  listAll(): Promise<Category[]>;
  /** Vehicles in each category (absent = none). */
  vehicleCounts(): Promise<Map<string, number>>;
  findBySlug(vehicleTypeId: string, slug: string): Promise<Category | null>;
  create(data: CategoryData): Promise<Category>;
  rename(id: string, name: string, slug: string): Promise<Category>;
  delete(id: string): Promise<void>;
}
