export const SUPPLIER_SCOPES = ["COMPANY", "VEHICLE"] as const;
export type SupplierScope = (typeof SUPPLIER_SCOPES)[number];

export interface Supplier {
  id: string;
  name: string;
  scope: SupplierScope;
  /** COMPANY: the fixed monthly cost. VEHICLE: the base used when linking. */
  monthlyAmount: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** A vehicle↔supplier link. `monthlyAmount` is the value FOR THAT vehicle. */
export interface VehicleSupplierLink {
  id: string;
  supplierId: string;
  vehicleId: string;
  monthlyAmount: number;
  active: boolean;
}

/** Link enriched with the vehicle (supplier detail view). */
export interface LinkWithVehicle extends VehicleSupplierLink {
  plate: string;
  vehicleLabel: string;
}

/** Link enriched with the supplier (vehicle detail view). */
export interface LinkWithSupplier extends VehicleSupplierLink {
  supplierName: string;
}
