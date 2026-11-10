import type { PaymentCardValues } from "./payment-card.dto";
import type { PaymentCard } from "./payment-card.entity";

export interface PaymentCardRepository {
  list(): Promise<PaymentCard[]>;
  findById(id: string): Promise<PaymentCard | null>;
  create(data: PaymentCardValues): Promise<PaymentCard>;
  update(id: string, data: PaymentCardValues): Promise<PaymentCard>;
  delete(id: string): Promise<void>;
  /** Fixed costs + recorded expenses that point at the card. */
  usageCount(id: string): Promise<number>;
}
