import { NotFoundError } from "../shared/errors";
import {
  financingSchema,
  updateFinancingSchema,
  type FinancingInput,
  type UpdateFinancingInput,
} from "./financing.dto";
import type { Financing } from "./financing.entity";
import type { FinancingRepository } from "./financing.repository";

export class FinancingService {
  constructor(private readonly repo: FinancingRepository) {}

  listByVehicle(vehicleId: string): Promise<Financing[]> {
    return this.repo.listByVehicle(vehicleId);
  }

  async getById(id: string): Promise<Financing> {
    const f = await this.repo.findById(id);
    if (!f) throw new NotFoundError("Financing", id);
    return f;
  }

  create(input: FinancingInput): Promise<Financing> {
    const data = financingSchema.parse(input);
    return this.repo.create(data);
  }

  async update(id: string, input: UpdateFinancingInput): Promise<Financing> {
    await this.getById(id);
    const data = updateFinancingSchema.parse(input);
    return this.repo.update(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.getById(id);
    await this.repo.delete(id);
  }
}
