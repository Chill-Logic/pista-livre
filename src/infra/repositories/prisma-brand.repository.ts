import type { PrismaClient, Brand as BrandRow } from "@prisma/client";
import { slugify } from "@/core/shared/slug";
import type { Brand } from "@/core/brands/brand.entity";
import type { BrandRepository } from "@/core/brands/brand.repository";

function toEntity(row: BrandRow): Brand {
  return { id: row.id, name: row.name, slug: row.slug };
}

export class PrismaBrandRepository implements BrandRepository {
  constructor(private readonly db: PrismaClient) {}

  async listAll(): Promise<Brand[]> {
    const rows = await this.db.brand.findMany({ orderBy: { name: "asc" } });
    return rows.map(toEntity);
  }

  async findOrCreate(name: string): Promise<Brand> {
    const slug = slugify(name);
    const row = await this.db.brand.upsert({
      where: { slug },
      update: {},
      create: { name: name.trim(), slug },
    });
    return toEntity(row);
  }
}
