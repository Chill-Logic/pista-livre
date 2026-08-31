import type { PaymentMethod } from "../ports/payment-gateway.port";
import type { Payment, PaymentPurpose, PaymentStatus } from "./payment.entity";

export interface PaymentSummary {
  id: string;
  rentalId: string | null;
  customerId: string | null;
  status: PaymentStatus;
}

/** Delinquency (inadimplência) metrics computed from our own charges. */
export interface DelinquencyStats {
  overdue: { count: number; amount: number };
  pending: { count: number; amount: number };
  paid: { count: number; lateCount: number; avgDaysLate: number };
  /** Overdue amount broken down by what the charge is for. */
  overdueByPurpose: { purpose: PaymentPurpose; count: number; amount: number }[];
  /** WHO is currently overdue (name + total + count), highest amount first. */
  delinquentCustomers: {
    customerId: string;
    name: string;
    amount: number;
    count: number;
  }[];
  /** Top late payers by how often they pay late (+ their average days late). */
  topLatePayers: {
    customerId: string;
    name: string;
    lateCount: number;
    avgDaysLate: number;
  }[];
}

export interface CreatePaymentData {
  rentalId: string | null;
  customerId: string | null;
  provider: string;
  externalId: string | null;
  externalReference: string | null;
  purpose: PaymentPurpose;
  label: string | null;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  dueDate: Date | null;
  invoiceUrl: string | null;
  finePercent: number | null;
  interestPercent: number | null;
}

export interface PaymentRepository {
  create(data: CreatePaymentData): Promise<Payment>;
  listByRental(rentalId: string): Promise<Payment[]>;
  findById(id: string): Promise<Payment | null>;
  /** Whether a charge of `purpose` already exists for the rental on `dueDate`. */
  existsForRentalOnDate(
    rentalId: string,
    purpose: PaymentPurpose,
    dueDate: Date,
  ): Promise<boolean>;
  /** Most recent RENT charge dueDate for a rental (null = none yet). */
  latestRentDueDate(rentalId: string): Promise<Date | null>;
  findByExternalId(
    provider: string,
    externalId: string,
  ): Promise<PaymentSummary | null>;
  updateStatus(id: string, status: PaymentStatus): Promise<PaymentSummary>;
  /** Patch value/dueDate/status/settlement (undefined = leave unchanged). */
  updateDetails(
    id: string,
    data: {
      amount?: number;
      dueDate?: Date | null;
      status?: PaymentStatus;
      invoiceUrl?: string | null;
      paidValue?: number | null;
      netValue?: number | null;
      paidAt?: Date | null;
    },
  ): Promise<PaymentSummary>;
  deleteById(id: string): Promise<void>;
  /** Aggregate delinquency metrics over our tracked charges. */
  delinquencyStats(): Promise<DelinquencyStats>;
}
