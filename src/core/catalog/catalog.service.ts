import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import type { CompanyRepository } from "../companies/company.repository";
import type { BrandRepository } from "../brands/brand.repository";
import type { ModelRepository } from "../models/model.repository";
import type { FileStorage } from "../ports/storage.port";
import {
  catalogItemSchema,
  catalogVariantSchema,
  type CatalogItemData,
  type CatalogItemInput,
  type CatalogVariantInput,
} from "./catalog.dto";
import {
  CATALOG_IMAGE_MAX_BYTES,
  CATALOG_IMAGE_TYPES,
  catalogKey,
  sameColor,
  type CatalogFleet,
  type CatalogItem,
  type CatalogVariant,
} from "./catalog.entity";
import type { CatalogRepository } from "./catalog.repository";

export interface CatalogImageUpload {
  filename: string;
  contentType: string;
  body: Buffer;
}

/** The catalogue as the staff sees it: items + the fleet behind each. */
export interface CatalogOverview {
  items: { item: CatalogItem; fleet: CatalogFleet | null }[];
  /** Model + year in the fleet with no catalogue item yet. */
  missing: CatalogFleet[];
}

/** Vehicle catalogue (model + year as a product, with its picture). */
export class CatalogService {
  constructor(
    private readonly repo: CatalogRepository,
    private readonly companies: CompanyRepository,
    private readonly storage: FileStorage,
    private readonly brands: BrandRepository,
    private readonly models: ModelRepository,
  ) {}

  async overview(): Promise<CatalogOverview> {
    const [items, fleet] = await Promise.all([this.repo.list(), this.repo.fleet()]);
    const byKey = new Map(fleet.map((f) => [catalogKey(f.modelId, f.year), f]));
    const listed = new Set(items.map((i) => catalogKey(i.modelId, i.year)));
    return {
      items: items.map((item) => ({
        item,
        fleet: byKey.get(catalogKey(item.modelId, item.year)) ?? null,
      })),
      missing: fleet.filter((f) => !listed.has(catalogKey(f.modelId, f.year))),
    };
  }

  async getById(id: string): Promise<CatalogItem> {
    const item = await this.repo.findById(id);
    if (!item) throw new NotFoundError("Item do catálogo", id);
    return item;
  }

  async create(input: CatalogItemInput): Promise<CatalogItem> {
    const data = await this.resolve(input);
    await this.assertFree(data.modelId, data.year);
    const company = await this.companies.getCurrent();
    return this.repo.create({ ...data, companyId: company?.id ?? null });
  }

  async update(id: string, input: CatalogItemInput): Promise<CatalogItem> {
    await this.getById(id);
    const data = await this.resolve(input);
    await this.assertFree(data.modelId, data.year, id);
    return this.repo.update(id, data);
  }

  /** Uploads the picture (replacing the previous one, which is deleted). */
  async setImage(id: string, file: CatalogImageUpload): Promise<CatalogItem> {
    const item = await this.getById(id);
    const stored = await this.store(id, file);
    const updated = await this.repo.setImage(id, {
      key: stored.key,
      contentType: file.contentType,
    });
    if (item.imageKey) await this.storage.delete(item.imageKey).catch(() => undefined);
    return updated;
  }

  async removeImage(id: string): Promise<CatalogItem> {
    const item = await this.getById(id);
    const updated = await this.repo.setImage(id, null);
    if (item.imageKey) await this.storage.delete(item.imageKey).catch(() => undefined);
    return updated;
  }

  /** The uploaded picture's bytes (null = none uploaded). */
  async readImage(id: string): Promise<{ body: Buffer; contentType: string } | null> {
    const item = await this.repo.findById(id);
    if (!item?.imageKey) return null;
    const body = await this.storage.read(item.imageKey);
    return body ? { body, contentType: item.imageContentType ?? "image/png" } : null;
  }

  /**
   * The catalogue is where a vehicle's model comes from: an item with units in
   * the fleet does not leave (inactivate it instead).
   */
  /** Adds a colour (same model + year, another paint). */
  async addVariant(id: string, input: CatalogVariantInput): Promise<CatalogItem> {
    const item = await this.getById(id);
    const data = catalogVariantSchema.parse(input);
    if (item.variants.some((v) => sameColor(v.color, data.color))) {
      throw new ConflictError(`A cor ${data.color} já está neste item`, { color: "Essa cor já está neste item" });
    }
    await this.repo.addVariant(id, data);
    return this.getById(id);
  }

  async updateVariant(id: string, variantId: string, input: CatalogVariantInput): Promise<CatalogItem> {
    const item = await this.getById(id);
    this.variantOf(item, variantId);
    const data = catalogVariantSchema.parse(input);
    if (item.variants.some((v) => v.id !== variantId && sameColor(v.color, data.color))) {
      throw new ConflictError(`A cor ${data.color} já está neste item`, { color: "Essa cor já está neste item" });
    }
    await this.repo.updateVariant(variantId, data);
    return this.getById(id);
  }

  async setVariantImage(id: string, variantId: string, file: CatalogImageUpload): Promise<CatalogItem> {
    const variant = this.variantOf(await this.getById(id), variantId);
    const stored = await this.store(id, file);
    await this.repo.setVariantImage(variantId, { key: stored.key, contentType: file.contentType });
    if (variant.imageKey) await this.storage.delete(variant.imageKey).catch(() => undefined);
    return this.getById(id);
  }

  async deleteVariant(id: string, variantId: string): Promise<CatalogItem> {
    const variant = this.variantOf(await this.getById(id), variantId);
    await this.repo.deleteVariant(variantId);
    if (variant.imageKey) await this.storage.delete(variant.imageKey).catch(() => undefined);
    return this.getById(id);
  }

  /** This colour becomes the item's cover. */
  async setDefaultVariant(id: string, variantId: string): Promise<CatalogItem> {
    this.variantOf(await this.getById(id), variantId);
    await this.repo.setDefaultVariant(id, variantId);
    return this.getById(id);
  }

  /** A colour's uploaded picture (null = none uploaded). */
  async readVariantImage(
    id: string,
    variantId: string,
  ): Promise<{ body: Buffer; contentType: string } | null> {
    const variant = (await this.repo.findById(id))?.variants.find((v) => v.id === variantId);
    if (!variant?.imageKey) return null;
    const body = await this.storage.read(variant.imageKey);
    return body ? { body, contentType: variant.imageContentType ?? "image/png" } : null;
  }

  async delete(id: string): Promise<void> {
    const item = await this.getById(id);
    const units = (await this.repo.fleet()).find(
      (f) => f.modelId === item.modelId && f.year === item.year,
    )?.units;
    if (units) {
      throw new ConflictError(
        `${item.modelName} ${item.year} tem ${units} ${units === 1 ? "veículo" : "veículos"} na frota: inative em vez de excluir`,
      );
    }
    await this.repo.delete(id);
    // The colours go with the item (cascade); their uploads too.
    const keys = [item.imageKey, ...item.variants.map((v) => v.imageKey)].filter(
      (key): key is string => Boolean(key),
    );
    await Promise.all(keys.map((key) => this.storage.delete(key).catch(() => undefined)));
  }

  private variantOf(item: CatalogItem, variantId: string): CatalogVariant {
    const variant = item.variants.find((v) => v.id === variantId);
    if (!variant) throw new NotFoundError("Item do catálogo", variantId);
    return variant;
  }

  /** Checks and stores an uploaded picture under the item's folder. */
  private async store(id: string, file: CatalogImageUpload) {
    if (!(CATALOG_IMAGE_TYPES as readonly string[]).includes(file.contentType)) {
      throw new ValidationError("Envie a imagem em PNG, JPG ou WebP", { file: "Use PNG, JPG ou WebP" });
    }
    if (file.body.length > CATALOG_IMAGE_MAX_BYTES) {
      throw new ValidationError("A imagem passa de 8 MB", { file: "A imagem passa de 8 MB" });
    }
    return this.storage.put({
      namespace: `catalog/${id}`,
      filename: file.filename,
      contentType: file.contentType,
      body: file.body,
    });
  }

  /** True when the model + year is in the catalogue (and active). */
  async isListed(modelId: string, year: number): Promise<boolean> {
    const item = await this.repo.findByModelYear(modelId, year);
    return Boolean(item?.active);
  }

  /** The body with the model resolved: by id, or brand + model by name. */
  private async resolve(input: CatalogItemInput): Promise<CatalogItemData> {
    const { brand, model, modelId, ...data } = catalogItemSchema.parse(input);
    if (modelId) {
      if (!(await this.models.listAll()).some((m) => m.id === modelId)) {
        throw new ValidationError("Modelo inválido", { model: "Escolha o modelo" });
      }
      return { ...data, modelId };
    }
    if (!brand) throw new ValidationError("Informe a marca", { brand: "Informe a marca" });
    if (!model) throw new ValidationError("Informe o modelo", { model: "Informe o modelo" });
    const brandRow = await this.brands.findOrCreate(brand);
    const modelRow = await this.models.findOrCreate(brandRow.id, model);
    return { ...data, modelId: modelRow.id };
  }

  private async assertFree(modelId: string, year: number, keep?: string) {
    const other = await this.repo.findByModelYear(modelId, year);
    if (other && other.id !== keep) {
      throw new ConflictError(`${other.brandName} ${other.modelName} ${year} já está no catálogo`);
    }
  }
}
