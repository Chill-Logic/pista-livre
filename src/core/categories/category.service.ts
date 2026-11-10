import { ConflictError, NotFoundError } from "../shared/errors";
import { slugify } from "../shared/slug";
import type { VehicleTypeRepository } from "../vehicle-types/vehicle-type.repository";
import { createCategorySchema, renameCategorySchema } from "./category.dto";
import type { Category } from "./category.entity";
import type { CategoryRepository } from "./category.repository";

/** A category with how many vehicles are in it (the screen's list). */
export interface CategoryWithUsage extends Category {
  vehicleCount: number;
}

/**
 * Vehicle categories, one type each (Gestão › Frota › Categorias). Renaming
 * keeps the vehicles in it; a category with vehicles can't be deleted.
 */
export class CategoryService {
  constructor(
    private readonly repo: CategoryRepository,
    private readonly types: VehicleTypeRepository,
  ) {}

  list(): Promise<Category[]> {
    return this.repo.listAll();
  }

  async listWithUsage(): Promise<CategoryWithUsage[]> {
    const [categories, counts] = await Promise.all([this.repo.listAll(), this.repo.vehicleCounts()]);
    return categories.map((category) => ({ ...category, vehicleCount: counts.get(category.id) ?? 0 }));
  }

  async create(input: unknown): Promise<Category> {
    const { vehicleTypeId, name } = createCategorySchema.parse(input);
    const types = await this.types.listAll();
    if (!types.some((type) => type.id === vehicleTypeId)) {
      throw new NotFoundError("VehicleType", vehicleTypeId);
    }
    const slug = slugify(name);
    await this.assertFree(vehicleTypeId, slug);
    return this.repo.create({ vehicleTypeId, name, slug });
  }

  async rename(id: string, input: unknown): Promise<Category> {
    const { name } = renameCategorySchema.parse(input);
    const category = await this.get(id);
    const slug = slugify(name);
    await this.assertFree(category.type.id, slug, id);
    return this.repo.rename(id, name, slug);
  }

  async delete(id: string): Promise<void> {
    await this.get(id);
    const count = (await this.repo.vehicleCounts()).get(id) ?? 0;
    if (count > 0) {
      throw new ConflictError(
        `A categoria tem ${count === 1 ? "1 veículo" : `${count} veículos`}: mude-os de categoria antes de excluir.`,
      );
    }
    await this.repo.delete(id);
  }

  private async get(id: string): Promise<Category> {
    const category = await this.repo.findById(id);
    if (!category) throw new NotFoundError("Category", id);
    return category;
  }

  private async assertFree(vehicleTypeId: string, slug: string, exceptId?: string): Promise<void> {
    const existing = await this.repo.findBySlug(vehicleTypeId, slug);
    if (existing && existing.id !== exceptId) {
      throw new ConflictError("Já existe uma categoria com esse nome nesse tipo.", {
        name: "Já existe nesse tipo",
      });
    }
  }
}
