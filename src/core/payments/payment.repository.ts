import type { PaymentMethod } from "../ports/payment-gateway.port";
import type { Payment, PaymentPurpose, PaymentStatus } from "./payment.entity";

export interface PaymentSummary {
  id: string;
  rentalId: string;
  status: PaymentStatus;
}

export interface CreatePaymentData {
  rentalId: string;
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
  /** Patch value/dueDate/status/invoiceUrl (undefined = leave unchanged). */
  updateDetails(
    id: string,
    data: {
      amount?: number;
      dueDate?: Date | null;
      status?: PaymentStatus;
      invoiceUrl?: string | null;
    },
  ): Promise<PaymentSummary>;
  deleteById(id: string): Promise<void>;
}
