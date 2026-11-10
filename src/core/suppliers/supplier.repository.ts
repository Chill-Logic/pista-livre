import type { Currency, ExpensePaymentMethod } from "../shared/currency";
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
  currency: Currency;
  paymentMethod: ExpensePaymentMethod | null;
  paymentCardId: string | null;
}

/** A monthly amount plus what converts it to reais (the projection's input). */
export interface MonthlyCost {
  amount: number;
  currency: Currency;
  paymentMethod: ExpensePaymentMethod | null;
  paymentCardId: string | null;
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

  // Analytics (amounts in each supplier's currency: the caller converts).
  /** The active, still valid COMPANY costs. */
  companyMonthlyCosts(): Promise<MonthlyCost[]>;
  /** vehicleId → its active links (with active, still valid supplier). */
  vehicleMonthlyCosts(): Promise<Map<string, MonthlyCost[]>>;
}
