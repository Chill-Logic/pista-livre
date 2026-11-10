import type { CatalogItem as Row, Prisma, PrismaClient } from "@prisma/client";
import type { CatalogFleet, CatalogItem } from "@/core/catalog/catalog.entity";
import type { CatalogItemData, CatalogVariantData } from "@/core/catalog/catalog.dto";
import type { CatalogRepository } from "@/core/catalog/catalog.repository";

const include = {
  model: { include: { brand: true } },
  variants: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
} satisfies Prisma.CatalogItemInclude;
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
    variants: row.variants.map((v) => ({
      id: v.id,
      color: v.color,
      imageKey: v.imageKey,
      imageContentType: v.imageContentType,
      imageUrl: v.imageUrl,
      swatch: v.swatch,
      isDefault: v.isDefault,
      sortOrder: v.sortOrder,
      updatedAt: v.updatedAt,
    })),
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

  async addVariant(itemId: string, data: CatalogVariantData): Promise<void> {
    const count = await this.prisma.catalogItemVariant.count({ where: { catalogItemId: itemId } });
    await this.prisma.catalogItemVariant.create({
      // The first colour is the cover until another is chosen.
      data: {
        catalogItemId: itemId,
        color: data.color,
        swatch: data.swatch,
        imageUrl: data.imageUrl,
        sortOrder: count,
        isDefault: count === 0,
      },
    });
  }

  async updateVariant(variantId: string, data: CatalogVariantData): Promise<void> {
    await this.prisma.catalogItemVariant.update({
      where: { id: variantId },
      data: { color: data.color, swatch: data.swatch, imageUrl: data.imageUrl },
    });
  }

  async setVariantImage(
    variantId: string,
    image: { key: string; contentType: string } | null,
  ): Promise<void> {
    await this.prisma.catalogItemVariant.update({
      where: { id: variantId },
      data: { imageKey: image?.key ?? null, imageContentType: image?.contentType ?? null },
    });
  }

  async deleteVariant(variantId: string): Promise<void> {
    const removed = await this.prisma.catalogItemVariant.delete({ where: { id: variantId } });
    // The cover left: the next colour takes its place.
    if (removed.isDefault) {
      const next = await this.prisma.catalogItemVariant.findFirst({
        where: { catalogItemId: removed.catalogItemId },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      });
      if (next) {
        await this.prisma.catalogItemVariant.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    }
  }

  async setDefaultVariant(itemId: string, variantId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.catalogItemVariant.updateMany({
        where: { catalogItemId: itemId },
        data: { isDefault: false },
      }),
      this.prisma.catalogItemVariant.update({ where: { id: variantId }, data: { isDefault: true } }),
    ]);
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
    const groups = new Map<
      string,
      CatalogFleet & { colorMap: Map<string, { units: number; available: number }> }
    >();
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
      const count = group.colorMap.get(label) ?? { units: 0, available: 0 };
      count.units += 1;
      if (v.status === "AVAILABLE") count.available += 1;
      group.colorMap.set(label, count);
    }
    return [...groups.values()]
      .map(({ colorMap, ...group }) => ({
        ...group,
        colors: [...colorMap]
          .map(([color, count]) => ({ color, ...count }))
          .sort((a, b) => b.units - a.units),
      }))
      .sort(byName);
  }
}
