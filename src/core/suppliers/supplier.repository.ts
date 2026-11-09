import type {
  LinkWithSupplier,
  LinkWithVehicle,
  Supplier,
  SupplierBilling,
  SupplierScope,
} from "./supplier.entity";

export interface SupplierData {
  name: string;
  scope: SupplierScope;
  monthlyAmount: number;
  active: boolean;
  billing: SupplierBilling;
  dueDay: number | null;
  startsOn: Date | null;
  endsOn: Date | null;
}

export interface SupplierRepository {
  create(data: SupplierData): Promise<Supplier>;
  update(id: string, data: SupplierData): Promise<Supplier>;
  findById(id: string): Promise<Supplier | null>;
  list(): Promise<Supplier[]>;
  delete(id: string): Promise<void>;

  // Vehicle links (for VEHICLE-scoped suppliers).
  listLinksBySupplier(supplierId: string): Promise<LinkWithVehicle[]>;
  listLinksByVehicle(vehicleId: string): Promise<LinkWithSupplier[]>;
  /** Every link of every supplier, with the vehicle (the month's bills). */
  listAllLinks(): Promise<LinkWithVehicle[]>;
  /** Create or update the per-vehicle amount for a link. */
  upsertLink(
    supplierId: string,
    vehicleId: string,
    monthlyAmount: number,
  ): Promise<void>;
  removeLink(supplierId: string, vehicleId: string): Promise<void>;
  /** Propagate a value to the given vehicles' links (bulk update). */
  setAmountForVehicles(
    supplierId: string,
    vehicleIds: string[],
    monthlyAmount: number,
  ): Promise<void>;

  // Analytics.
  companyMonthlyTotal(): Promise<number>;
  /** vehicleId → Σ active links (with active supplier) monthly amount. */
  vehicleMonthlyByVehicle(): Promise<Map<string, number>>;
}
