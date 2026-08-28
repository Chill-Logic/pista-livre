import type { Prisma, PrismaClient } from "@prisma/client";
import { slugify } from "@/core/shared/slug";
import type { Model } from "@/core/models/model.entity";
import type { ModelRepository } from "@/core/models/model.repository";

type ModelWithBrand = Prisma.ModelGetPayload<{ include: { brand: true } }>;

function toEntity(row: ModelWithBrand): Model {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    brand: { id: row.brand.id, name: row.brand.name, slug: row.brand.slug },
  };
}

export class PrismaModelRepository implements ModelRepository {
  constructor(private readonly db: PrismaClient) {}

  async listAll(): Promise<Model[]> {
    const rows = await this.db.model.findMany({
      include: { brand: true },
      orderBy: [{ brand: { name: "asc" } }, { name: "asc" }],
    });
    return rows.map(toEntity);
  }

  async findOrCreate(brandId: string, name: string): Promise<Model> {
    const slug = slugify(name);
    const row = await this.db.model.upsert({
      where: { brandId_slug: { brandId, slug } },
      update: {},
      create: { name: name.trim(), slug, brandId },
      include: { brand: true },
    });
    return toEntity(row);
  }
}
