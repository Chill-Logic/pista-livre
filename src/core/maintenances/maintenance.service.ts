import { NotFoundError } from "../shared/errors";
import {
  createMaintenanceSchema,
  updateMaintenanceSchema,
  type CreateMaintenanceInput,
  type UpdateMaintenanceInput,
} from "./maintenance.dto";
import type { Maintenance } from "./maintenance.entity";
import type {
  MaintenanceListItem,
  MaintenanceRepository,
} from "./maintenance.repository";

/** Maintenance use cases. Documents (receipts/invoices) are polymorphic. */
export class MaintenanceService {
  constructor(private readonly repo: MaintenanceRepository) {}

  async create(input: CreateMaintenanceInput): Promise<Maintenance> {
    const data = createMaintenanceSchema.parse(input);
    return this.repo.create({
      vehicleId: data.vehicleId,
      rentalId: data.rentalId,
      type: data.type,
      performedAt: data.performedAt,
      services: data.services,
      serviceDetails: data.serviceDetails,
      mileage: data.mileage,
      cost: data.cost,
      provider: data.provider,
      description: data.description,
      performedByUserId: data.performedByUserId,
      performedByCustomerId: data.performedByCustomerId,
    });
  }

  async update(
    id: string,
    input: UpdateMaintenanceInput,
  ): Promise<Maintenance> {
    const data = updateMaintenanceSchema.parse(input);
    await this.getById(id); // 404 if missing
    return this.repo.update(id, {
      type: data.type,
      performedAt: data.performedAt,
      services: data.services,
      serviceDetails: data.serviceDetails,
      mileage: data.mileage,
      cost: data.cost,
      provider: data.provider,
      description: data.description,
    });
  }

  async getById(id: string): Promise<Maintenance> {
    const maintenance = await this.repo.findById(id);
    if (!maintenance) throw new NotFoundError("Maintenance", id);
    return maintenance;
  }

  byIds(ids: string[]): Promise<Maintenance[]> {
    return this.repo.findByIds(ids);
  }

  listByVehicle(vehicleId: string): Promise<Maintenance[]> {
    return this.repo.listByVehicle(vehicleId);
  }

  listByRental(rentalId: string): Promise<Maintenance[]> {
    return this.repo.listByRental(rentalId);
  }

  latestMileageReading(
    vehicleId: string,
  ): Promise<{ mileage: number; at: Date } | null> {
    return this.repo.latestMileageReading(vehicleId);
  }

  listAll(): Promise<MaintenanceListItem[]> {
    return this.repo.listAll();
  }

  distinctProviders(): Promise<string[]> {
    return this.repo.distinctProviders();
  }

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.delete(id);
  }
}
