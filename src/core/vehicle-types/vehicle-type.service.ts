import type { VehicleType } from "./vehicle-type.entity";
import type { VehicleTypeRepository } from "./vehicle-type.repository";

export class VehicleTypeService {
  constructor(private readonly repo: VehicleTypeRepository) {}

  list(): Promise<VehicleType[]> {
    return this.repo.listAll();
  }
}
