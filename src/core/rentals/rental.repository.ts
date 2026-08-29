import type { RatePeriod } from "../vehicles/vehicle.entity";
import type { Page, PageQuery } from "../shared/pagination";
import type {
  CautionInstallment,
  CautionType,
  PaymentMethod,
  Rental,
  RentalSource,
  RentalStatus,
} from "./rental.entity";

export interface CreateRentalData {
  code: string;
  customerId: string;
  vehicleId: string;
  startDate: Date;
  endDate: Date | null;
  rate: number;
  ratePeriod: RatePeriod;
  paymentMethod: PaymentMethod | null;
  paymentWeekday: number | null;
  cautionType: CautionType | null;
  cautionTotal: number | null;
  cautionInstallmentValue: number | null;
  cautionWeekday: number | null;
  cautionInstallments: CautionInstallment[] | null;
  status: RentalStatus;
  source: RentalSource;
  notes: string | null;
}

/** Editable fields (code/status/source are managed separately). */
export type UpdateRentalData = Omit<
  CreateRentalData,
  "code" | "status" | "source"
>;

export interface ListRentalsFilter extends PageQuery {
  status?: RentalStatus;
  customerId?: string;
  vehicleId?: string;
  search?: string;
}

export interface RentalRepository {
  create(data: CreateRentalData): Promise<Rental>;
  findById(id: string): Promise<Rental | null>;
  findByIds(ids: string[]): Promise<Rental[]>;
  /** All rentals of a customer, newest first (customer portal history). */
  listByCustomer(customerId: string): Promise<Rental[]>;
  /** Active rentals for the given vehicles (to show who is renting each). */
  findActiveByVehicleIds(vehicleIds: string[]): Promise<Rental[]>;
  /** All ACTIVE rentals (for revenue/dashboard). */
  listActive(): Promise<Rental[]>;
  /** Every rental (for per-vehicle revenue/profitability). */
  listAll(): Promise<Rental[]>;
  list(filter: ListRentalsFilter): Promise<Page<Rental>>;
  update(id: string, data: UpdateRentalData): Promise<Rental>;
  updateStatus(id: string, status: RentalStatus): Promise<Rental>;
  delete(id: string): Promise<void>;
}
