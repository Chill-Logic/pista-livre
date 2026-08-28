import type { Prisma, PrismaClient } from "@prisma/client";
import type { Category } from "@/core/categories/category.entity";
import type { CategoryRepository } from "@/core/categories/category.repository";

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
}
