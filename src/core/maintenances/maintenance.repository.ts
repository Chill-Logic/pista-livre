import type { Maintenance, MaintenanceType } from "./maintenance.entity";
import type { MaintenancePaidBy } from "./maintenance-payer";

export interface CreateMaintenanceData {
  vehicleId: string;
  rentalId: string | null;
  type: MaintenanceType;
  performedAt: Date;
  services: string[];
  serviceDetails: Record<string, string> | null;
  mileage: number | null;
  cost: number | null;
  provider: string | null;
  description: string | null;
  performedByUserId: string | null;
  performedByCustomerId: string | null;
  paidBy: MaintenancePaidBy;
}

/** Editable fields (vehicle/rental/who are immutable). */
export type UpdateMaintenanceData = Omit<
  CreateMaintenanceData,
  "vehicleId" | "rentalId" | "performedByUserId" | "performedByCustomerId" | "paidBy"
> & {
  /** undefined = keeps who paid. */
  paidBy?: MaintenancePaidBy;
  /** undefined = keeps the rental; null = unlinks. Always one of the SAME vehicle. */
  rentalId?: string | null;
};

/** Read model for the global maintenance list. */
export interface MaintenanceListItem {
  id: string;
  vehicleId: string;
  plate: string;
  vehicleLabel: string;
  rentalId: string | null;
  rentalCode: string | null;
  type: MaintenanceType;
  services: string[];
  serviceDetails: Record<string, string> | null;
  cost: number | null;
  mileage: number | null;
  provider: string | null;
  performedAt: Date;
  /** Portal customer who registered it (null = staff). */
  performedByCustomerId: string | null;
  paidBy: MaintenancePaidBy;
}

export interface MaintenanceRepository {
  create(data: CreateMaintenanceData): Promise<Maintenance>;
  update(id: string, data: UpdateMaintenanceData): Promise<Maintenance>;
  findById(id: string): Promise<Maintenance | null>;
  findByIds(ids: string[]): Promise<Maintenance[]>;
  listByVehicle(vehicleId: string): Promise<Maintenance[]>;
  listByRental(rentalId: string): Promise<Maintenance[]>;
  /** Latest maintenance odometer reading (ignores records without km). */
  latestMileageReading(
    vehicleId: string,
  ): Promise<{ mileage: number; at: Date } | null>;
  /** All maintenances, newest performed first, enriched with vehicle + rental. */
  listAll(): Promise<MaintenanceListItem[]>;
  /** Distinct non-empty provider names (for the creatable combobox). */
  distinctProviders(): Promise<string[]>;
  delete(id: string): Promise<void>;
}
