import type { RateSegment } from "./rate-segments";
import type { RatePeriod } from "../vehicles/vehicle.entity";
import type { Page, PageQuery } from "../shared/pagination";
import type { ChargeChannel } from "../payments/payment.entity";
import type {
  CautionInstallment,
  CautionType,
  PaymentMethod,
  Rental,
  RentalSource,
  RentalStatus,
  RentBillingTiming,
  WaivedDay,
  RentCredit,
  AdditionalDriver,
  RentalTerminationReason,
  MaintenanceRule,
  PendingFirstCharge,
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
  rentBillingTiming: RentBillingTiming;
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

export interface RentalHandoverData {
  handoverAt: Date;
  handoverByUserId: string | null;
  handoverInspectionId: string | null;
  /** true = registered without an exit inspection; null = unknown (automatic). */
  handoverWithoutInspection: boolean | null;
}

/** The Json lists `updateJsonFields` writes (absent = unchanged). */
export interface RentalJsonPatch {
  billingWaivedDays?: WaivedDay[];
  rentCredits?: RentCredit[];
  additionalDrivers?: AdditionalDriver[];
  rateSegments?: RateSegment[];
}

export interface RentalRepository {
  create(data: CreateRentalData): Promise<Rental>;
  findById(id: string): Promise<Rental | null>;
  findByIds(ids: string[]): Promise<Rental[]>;
  /** All rentals of a customer, newest first (customer portal history). */
  listByCustomer(customerId: string): Promise<Rental[]>;
  /** The rentals holding a vehicle (any of `statuses`), newest first — except `exceptId`. */
  findOpenByVehicle(vehicleId: string, statuses: readonly RentalStatus[], exceptId?: string): Promise<Rental[]>;
  /** SYSTEM rentals in one of these statuses (the ones that hold a vehicle). */
  listOpenSystem(statuses: readonly RentalStatus[]): Promise<Rental[]>;
  /** Active rentals for the given vehicles (to show who is renting each). */
  findActiveByVehicleIds(vehicleIds: string[]): Promise<Rental[]>;
  /** All ACTIVE rentals (for revenue/dashboard). */
  listActive(): Promise<Rental[]>;
  /** Every rental (for per-vehicle revenue/profitability). */
  listAll(): Promise<Rental[]>;
  list(filter: ListRentalsFilter): Promise<Page<Rental>>;
  update(id: string, data: UpdateRentalData): Promise<Rental>;
  updateStatus(id: string, status: RentalStatus): Promise<Rental>;
  /**
   * Toggle rent auto-billing (opt-in, set via a dedicated confirmed action).
   * `channel` só é gravado ao LIGAR — é a decisão que o staff confirma no modal.
   */
  setAutoBilling(
    id: string,
    enabled: boolean,
    channel?: ChargeChannel,
    /** Só ao ligar: a 1ª cobrança adiada (null limpa). Desligar sempre limpa. */
    pendingFirstCharge?: PendingFirstCharge | null,
  ): Promise<Rental>;
  /** A 1ª cobrança adiada saiu (ou deixou de valer): limpa a pendência. */
  clearPendingFirstCharge(id: string): Promise<void>;
  /** Dias da semana sem cobrança na diária (0=Dom..6=Sáb). */
  setBillingSkipWeekdays(id: string, weekdays: number[]): Promise<Rental>;
  /**
   * Read-modify-write of the rental's Json lists (abonos, descontos,
   * condutores, linha do tempo de valores) WITHOUT lost updates: reads the
   * rental, asks `mutate` for the new lists (null = nothing to change; it may
   * throw a validation error) and writes only if nobody wrote in between
   * (optimistic `version`); otherwise re-reads and asks again (short retry),
   * then gives up with a 409. Writing `rateSegments` also writes the stored
   * current rate/period in the same update.
   */
  updateJsonFields(id: string, mutate: (rental: Rental) => RentalJsonPatch | null): Promise<Rental>;
  /**
   * Refreshes ONLY the stored copy of the current rate/period (for SQL
   * readers) when a scheduled value segment starts today; never touches the
   * segments. Returns the new period when it changed, else null.
   */
  refreshStoredCurrentRate(id: string): Promise<{ ratePeriod: RatePeriod } | null>;
  /** De quando a conciliação da diária conta (null = 1ª cobrança). */
  setRentReconcileFrom(id: string, from: Date | null): Promise<Rental>;
  /** Records the vehicle handover (date, who, the exit inspection or none). */
  setHandover(id: string, data: RentalHandoverData): Promise<Rental>;
  setCautionAutoBilling(id: string, enabled: boolean): Promise<Rental>;
  setMaintenanceRule(id: string, rule: MaintenanceRule, reimbursementAllowed: boolean): Promise<Rental>;
  /** Signed onwards (not over) with the caução on automatic. */
  listCautionAutoBilling(): Promise<Rental[]>;
  /** RETURNED + endDate + termination record + auto-billing off, in one write. */
  terminate(id: string, data: TerminateRentalData): Promise<Rental>;
  /** All ACTIVE rentals with auto-billing enabled (for the daily job). */
  listAutoBillingActive(): Promise<Rental[]>;
  delete(id: string): Promise<void>;
}

export interface TerminateRentalData {
  date: Date;
  reasons: RentalTerminationReason[];
  otherReason: string | null;
  notes: string | null;
  byUserId: string | null;
}
