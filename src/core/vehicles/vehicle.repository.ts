import type { Page, PageQuery } from "../shared/pagination";
import type { RatePeriod, Vehicle, VehicleStatus } from "./vehicle.entity";

export interface CreateVehicleData {
  plate: string;
  modelId: string;
  year: number;
  categoryId: string;
  color: string | null;
  chassis: string;
  renavam: string;
  rate: number;
  ratePeriod: RatePeriod;
  mileage: number;
  /** null = the company. */
  titleHolderPartnerId: string | null;
  ownerPartnerId: string | null;
}

export interface ListVehiclesFilter extends PageQuery {
  status?: VehicleStatus;
  /** true = has an ACTIVE rental; false = has none (status may lag behind). */
  rented?: boolean;
  typeSlug?: string;
  search?: string;
  /** "company" = the company's own; a partner id = owned by that partner. */
  owner?: string;
}

/**
 * Outbound port for vehicle persistence. The service depends on this interface,
 * never on Prisma.
 */
export interface VehicleRepository {
  create(data: CreateVehicleData): Promise<Vehicle>;
  findById(id: string): Promise<Vehicle | null>;
  findByIds(ids: string[]): Promise<Vehicle[]>;
  findByPlate(plate: string): Promise<Vehicle | null>;
  list(filter: ListVehiclesFilter): Promise<Page<Vehicle>>;
  /** Every vehicle (for dashboards/stats). */
  listAll(): Promise<Vehicle[]>;
  update(id: string, data: CreateVehicleData): Promise<Vehicle>;
  updateStatus(id: string, status: VehicleStatus): Promise<Vehicle>;
  delete(id: string): Promise<void>;
  /** Distinct years already registered, newest first — for form suggestions. */
  distinctYears(): Promise<number[]>;
}
