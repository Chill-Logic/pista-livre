import type { CatalogItem as Row, Prisma, PrismaClient } from "@prisma/client";
import type { CatalogFleet, CatalogItem } from "@/core/catalog/catalog.entity";
import type { CatalogItemData } from "@/core/catalog/catalog.dto";
import type { CatalogRepository } from "@/core/catalog/catalog.repository";

const include = { model: { include: { brand: true } } } satisfies Prisma.CatalogItemInclude;
type RowWithModel = Row & Prisma.CatalogItemGetPayload<{ include: typeof include }>;

function toEntity(row: RowWithModel): CatalogItem {
  return {
    id: row.id,
    companyId: row.companyId,
    modelId: row.modelId,
    brandName: row.model.brand.name,
    modelName: row.model.name,
    year: row.year,
    description: row.description,
    imageKey: row.imageKey,
    imageContentType: row.imageContentType,
    imageUrl: row.imageUrl,
    active: row.active,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const byName = (a: { brandName: string; modelName: string; year: number }, b: typeof a) =>
  a.brandName.localeCompare(b.brandName) ||
  a.modelName.localeCompare(b.modelName) ||
  b.year - a.year;

export class PrismaCatalogRepository implements CatalogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(): Promise<CatalogItem[]> {
    const rows = await this.prisma.catalogItem.findMany({ include });
    return rows.map(toEntity).sort((a, b) => a.sortOrder - b.sortOrder || byName(a, b));
  }

  async findById(id: string): Promise<CatalogItem | null> {
    const row = await this.prisma.catalogItem.findUnique({ where: { id }, include });
    return row ? toEntity(row) : null;
  }

  async findByModelYear(modelId: string, year: number): Promise<CatalogItem | null> {
    const row = await this.prisma.catalogItem.findUnique({
      where: { modelId_year: { modelId, year } },
      include,
    });
    return row ? toEntity(row) : null;
  }

  async create(data: CatalogItemData & { companyId: string | null }): Promise<CatalogItem> {
    return toEntity(await this.prisma.catalogItem.create({ data, include }));
  }

  async update(id: string, data: CatalogItemData): Promise<CatalogItem> {
    return toEntity(await this.prisma.catalogItem.update({ where: { id }, data, include }));
  }

  async setImage(
    id: string,
    image: { key: string; contentType: string } | null,
  ): Promise<CatalogItem> {
    return toEntity(
      await this.prisma.catalogItem.update({
        where: { id },
        data: { imageKey: image?.key ?? null, imageContentType: image?.contentType ?? null },
        include,
      }),
    );
  }

  async delete(id: string): Promise<void> {
    await this.prisma.catalogItem.delete({ where: { id } });
  }

  async fleet(): Promise<CatalogFleet[]> {
    const vehicles = await this.prisma.vehicle.findMany({
      where: { status: { not: "INACTIVE" } },
      select: {
        modelId: true,
        year: true,
        color: true,
        status: true,
        model: { select: { name: true, brand: { select: { name: true } } } },
        category: { select: { vehicleType: { select: { name: true } } } },
      },
    });
    const groups = new Map<string, CatalogFleet & { colorMap: Map<string, number> }>();
    for (const v of vehicles) {
      const key = `${v.modelId}:${v.year}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          modelId: v.modelId,
          brandName: v.model.brand.name,
          modelName: v.model.name,
          year: v.year,
          vehicleType: v.category?.vehicleType?.name ?? null,
          units: 0,
          available: 0,
          colors: [],
          colorMap: new Map(),
        };
        groups.set(key, group);
      }
      group.units += 1;
      if (v.status === "AVAILABLE") group.available += 1;
      // "vermelha" and "Vermelha " are one colour.
      const color = (v.color ?? "").trim();
      const label = color ? color[0].toUpperCase() + color.slice(1).toLowerCase() : "Sem cor";
      group.colorMap.set(label, (group.colorMap.get(label) ?? 0) + 1);
    }
    return [...groups.values()]
      .map(({ colorMap, ...group }) => ({
        ...group,
        colors: [...colorMap].map(([color, units]) => ({ color, units })).sort((a, b) => b.units - a.units),
      }))
      .sort(byName);
  }
}
