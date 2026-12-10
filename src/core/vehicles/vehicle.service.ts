import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import type { EventBus } from "../ports/event-bus.port";
import type { Page } from "../shared/pagination";
import type { CategoryRepository } from "../categories/category.repository";
import type { BrandRepository } from "../brands/brand.repository";
import type { ModelRepository } from "../models/model.repository";
import type { CatalogRepository } from "../catalog/catalog.repository";
import {
  createVehicleSchema,
  listVehiclesSchema,
  updateVehicleStatusSchema,
  type CreateVehicleInput,
  type ListVehiclesInput,
  type UpdateVehicleStatusInput,
} from "./vehicle.dto";
import { canTransition, type Vehicle, type VehicleStatus } from "./vehicle.entity";
import type { VehicleRepository } from "./vehicle.repository";

/**
 * Vehicle use cases. Depends only on ports (repository, event bus). Validation,
 * invariants and event emission live here — controllers stay thin.
 */
export class VehicleService {
  constructor(
    private readonly repo: VehicleRepository,
    private readonly categories: CategoryRepository,
    private readonly brands: BrandRepository,
    private readonly models: ModelRepository,
    private readonly events: EventBus,
    private readonly catalog: CatalogRepository,
    /**
     * The status the vehicle's open rental implies (null = none holds it).
     * Leaving maintenance goes back to it instead of "disponível".
     */
    private readonly statusHeldByRental: (vehicleId: string) => Promise<VehicleStatus | null> = async () => null,
  ) {}

  /**
   * A vehicle's model comes from the catalogue: model + year must be there
   * (and active) before a unit of it enters the fleet.
   */
  private async assertInCatalog(modelId: string, brand: string, model: string, year: number) {
    const item = await this.catalog.findByModelYear(modelId, year);
    if (!item?.active) {
      const message = `Cadastre ${brand} ${model} ${year} no catálogo antes de incluir o veículo`;
      throw new ValidationError(message, { model: message });
    }
  }

  async create(input: CreateVehicleInput): Promise<Vehicle> {
    const { brand, model, ...data } = createVehicleSchema.parse(input);

    const category = await this.categories.findById(data.categoryId);
    if (!category) {
      throw new ValidationError("Categoria inválida");
    }

    const existing = await this.repo.findByPlate(data.plate);
    if (existing) {
      const message = `Já existe um veículo com a placa ${data.plate}`;
      throw new ConflictError(message, { plate: message });
    }

    // Resolve brand/model names to catalogue rows (creating them if new).
    const brandRow = await this.brands.findOrCreate(brand);
    const modelRow = await this.models.findOrCreate(brandRow.id, model);
    await this.assertInCatalog(modelRow.id, brand, model, data.year);

    const vehicle = await this.repo.create({
      ...data,
      modelId: modelRow.id,
      color: data.color ?? null,
    });

    this.events.publish({
      type: "vehicle.created",
      payload: { id: vehicle.id, plate: vehicle.plate },
    });

    return vehicle;
  }

  async update(id: string, input: CreateVehicleInput): Promise<Vehicle> {
    const { brand, model, ...data } = createVehicleSchema.parse(input);
    const current = await this.getById(id); // 404 if missing

    const category = await this.categories.findById(data.categoryId);
    if (!category) throw new ValidationError("Categoria inválida");

    const brandRow = await this.brands.findOrCreate(brand);
    const modelRow = await this.models.findOrCreate(brandRow.id, model);
    // Only a change of model/year asks for the catalogue: an item inactivated
    // later does not lock the edit of the units already in the fleet.
    if (modelRow.id !== current.model.id || data.year !== current.year) {
      await this.assertInCatalog(modelRow.id, brand, model, data.year);
    }

    return this.repo.update(id, {
      ...data,
      modelId: modelRow.id,
      color: data.color ?? null,
    });
  }

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.delete(id);
  }

  async getById(id: string): Promise<Vehicle> {
    const vehicle = await this.repo.findById(id);
    if (!vehicle) throw new NotFoundError("Vehicle", id);
    return vehicle;
  }

  byIds(ids: string[]): Promise<Vehicle[]> {
    return this.repo.findByIds(ids);
  }

  async list(input: ListVehiclesInput): Promise<Page<Vehicle>> {
    const filter = listVehiclesSchema.parse(input);
    return this.repo.list(filter);
  }

  listAll(): Promise<Vehicle[]> {
    return this.repo.listAll();
  }

  listYears(): Promise<number[]> {
    return this.repo.distinctYears();
  }

  async changeStatus(
    id: string,
    input: UpdateVehicleStatusInput,
  ): Promise<Vehicle> {
    const { status } = updateVehicleStatusSchema.parse(input);
    const vehicle = await this.getById(id);

    if (!canTransition(vehicle.status, status)) {
      throw new ValidationError(
        `Não é possível mudar o status de ${vehicle.status} para ${status}`,
      );
    }

    // Out of maintenance with a rental still holding the vehicle (rented,
    // reserved…): back to what the rental says, never "disponível" by force.
    const target =
      vehicle.status === "MAINTENANCE" && status === "AVAILABLE"
        ? ((await this.statusHeldByRental(id)) ?? status)
        : status;
    const updated = await this.repo.updateStatus(id, target);

    this.events.publish({
      type: "vehicle.status_changed",
      payload: { id: updated.id, plate: updated.plate, status: updated.status },
    });

    return updated;
  }
}
