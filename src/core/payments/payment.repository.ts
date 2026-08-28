import type { PaymentStatus } from "./payment.entity";

export interface PaymentSummary {
  id: string;
  rentalId: string;
  status: PaymentStatus;
}

export interface PaymentRepository {
  findByExternalId(
    provider: string,
    externalId: string,
  ): Promise<PaymentSummary | null>;
  updateStatus(id: string, status: PaymentStatus): Promise<PaymentSummary>;
}
