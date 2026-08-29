import type { Financing } from "./financing.entity";

export interface CreateFinancingData {
  vehicleId: string;
  label: string | null;
  monthlyAmount: number;
  remainingInstallments: number;
  active: boolean;
}
export type UpdateFinancingData = Omit<CreateFinancingData, "vehicleId">;

/** Active financing contribution for the projection. */
export interface FinancingTerm {
  monthlyAmount: number;
  remainingInstallments: number;
}

export interface FinancingRepository {
  create(data: CreateFinancingData): Promise<Financing>;
  update(id: string, data: UpdateFinancingData): Promise<Financing>;
  findById(id: string): Promise<Financing | null>;
  listByVehicle(vehicleId: string): Promise<Financing[]>;
  delete(id: string): Promise<void>;
  /** vehicleId → active financings (monthly + remaining), for projections. */
  activeByVehicle(): Promise<Map<string, FinancingTerm[]>>;
}
