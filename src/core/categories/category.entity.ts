import type { VehicleType } from "../vehicle-types/vehicle-type.entity";

/** A vehicle category belonging to a single vehicle type. */
export interface Category {
  id: string;
  name: string;
  slug: string;
  type: VehicleType;
}
