import type { Currency, ExpensePaymentMethod } from "../shared/currency";

export const SUPPLIER_SCOPES = ["COMPANY", "VEHICLE"] as const;
export type SupplierScope = (typeof SUPPLIER_SCOPES)[number];

/** How the bill arrives each month (only VEHICLE can be PER_VEHICLE). */
export const SUPPLIER_BILLINGS = ["SINGLE", "PER_VEHICLE"] as const;
export type SupplierBilling = (typeof SUPPLIER_BILLINGS)[number];

export interface Supplier {
  id: string;
  name: string;
  scope: SupplierScope;
  /** COMPANY: the fixed monthly cost. VEHICLE: the base used when linking. */
  monthlyAmount: number;
  active: boolean;
  billing: SupplierBilling;
  /** Due day (1–31) when known; a short month falls on its last day. */
  dueDay: number | null;
  /** First month it exists (1st, UTC). null = the month it was created. */
  startsOn: Date | null;
  /** Last month it applies (1st, UTC). null = no end. */
  endsOn: Date | null;
  /** Currency of `monthlyAmount` and of the vehicle links' amounts. */
  currency: Currency;
  /** How it's paid (null = not told) and, by card, which one. */
  paymentMethod: ExpensePaymentMethod | null;
  paymentCardId: string | null;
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
  /** What converts the link's amount (in the supplier's currency). */
  currency: Currency;
  paymentMethod: ExpensePaymentMethod | null;
  paymentCardId: string | null;
}
