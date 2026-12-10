export const MAINTENANCE_TYPES = [
  "PREVENTIVE",
  "CORRECTIVE",
  "REVISION",
  "OTHER",
] as const;
export type MaintenanceType = (typeof MAINTENANCE_TYPES)[number];

/** Work categories a maintenance may cover (multi-select). */
export const MAINTENANCE_SERVICES = [
  "FLUIDS", // troca de fluidos/óleo
  "PARTS", // substituição de peças
  "TIRES", // pneus
  "BRAKES", // freios
  "SUSPENSION", // suspensão
  "ELECTRICAL", // parte elétrica
  "REVISION", // revisão geral
  "BODYWORK", // funilaria/pintura
  "OTHER", // outros
] as const;
export type MaintenanceService = (typeof MAINTENANCE_SERVICES)[number];

import type { MaintenancePaidBy } from "./maintenance-payer";

/** A performed maintenance. Belongs to a vehicle; may be tied to a rental. */
export interface Maintenance {
  id: string;
  vehicleId: string;
  rentalId: string | null;
  type: MaintenanceType;
  /** The day the maintenance happened (supports retroactive records). */
  performedAt: Date;
  services: string[];
  /** Optional per-service spec, keyed by service code (e.g. FLUIDS → "20w50"). */
  serviceDetails: Record<string, string> | null;
  mileage: number | null;
  cost: number | null;
  provider: string | null;
  description: string | null;
  performedByUserId: string | null;
  /** Portal customer who registered it (null = staff). */
  performedByCustomerId: string | null;
  /** Who paid the shop — a stored fact, NOT derived from who registered. */
  paidBy: MaintenancePaidBy;
  createdAt: Date;
}
