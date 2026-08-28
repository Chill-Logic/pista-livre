import type { VehicleType } from "./vehicle-type.entity";

export interface VehicleTypeRepository {
  listAll(): Promise<VehicleType[]>;
}
