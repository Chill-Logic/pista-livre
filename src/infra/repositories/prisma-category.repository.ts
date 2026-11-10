import type { Prisma, PrismaClient } from "@prisma/client";
import type { Category } from "@/core/categories/category.entity";
import type {
  CategoryData,
  CategoryRepository,
} from "@/core/categories/category.repository";

type CategoryWithType = Prisma.CategoryGetPayload<{
  include: { vehicleType: true };
}>;

function toEntity(row: CategoryWithType): Category {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    type: {
      id: row.vehicleType.id,
      name: row.vehicleType.name,
      slug: row.vehicleType.slug,
    },
  };
}

export class PrismaCategoryRepository implements CategoryRepository {
  constructor(private readonly db: PrismaClient) {}

  async findById(id: string): Promise<Category | null> {
    const row = await this.db.category.findUnique({
      where: { id },
      include: { vehicleType: true },
    });
    return row ? toEntity(row) : null;
  }

  async listAll(): Promise<Category[]> {
    const rows = await this.db.category.findMany({
      include: { vehicleType: true },
      orderBy: [{ vehicleType: { name: "asc" } }, { name: "asc" }],
    });
    return rows.map(toEntity);
  }

  async vehicleCounts(): Promise<Map<string, number>> {
    const rows = await this.db.vehicle.groupBy({ by: ["categoryId"], _count: { _all: true } });
    return new Map(rows.map((row) => [row.categoryId, row._count._all]));
  }

  async findBySlug(vehicleTypeId: string, slug: string): Promise<Category | null> {
    const row = await this.db.category.findUnique({
      where: { vehicleTypeId_slug: { vehicleTypeId, slug } },
      include: { vehicleType: true },
    });
    return row ? toEntity(row) : null;
  }

  async create(data: CategoryData): Promise<Category> {
    return toEntity(await this.db.category.create({ data, include: { vehicleType: true } }));
  }

  async rename(id: string, name: string, slug: string): Promise<Category> {
    return toEntity(
      await this.db.category.update({ where: { id }, data: { name, slug }, include: { vehicleType: true } }),
    );
  }

  async delete(id: string): Promise<void> {
    await this.db.category.delete({ where: { id } });
  }
}
