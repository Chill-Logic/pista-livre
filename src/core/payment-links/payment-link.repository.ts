import type { GroupedCharge, PaymentLink } from "./payment-link.entity";

export interface CreatePaymentLinkData {
  token: string;
  kind: "BALANCE" | "CHARGE";
  rentalId: string | null;
  customerId: string;
  amount: number;
  description: string;
  referenceDate: string;
  expiresAt: Date | null;
  pixPaymentId: string | null;
  groupedCharges: GroupedCharge[];
  createdByUserId: string | null;
}

export interface PaymentLinkRepository {
  create(data: CreatePaymentLinkData): Promise<PaymentLink>;
  findById(id: string): Promise<PaymentLink | null>;
  findByToken(token: string): Promise<PaymentLink | null>;
  findByPixPaymentId(paymentId: string): Promise<PaymentLink | null>;
  listByRental(rentalId: string): Promise<PaymentLink[]>;
  update(id: string, data: Partial<Omit<PaymentLink, "id" | "token" | "createdAt" | "updatedAt">>): Promise<PaymentLink>;
  /** +1 recusa de cartão; devolve o total. */
  addFailedCardAttempt(id: string): Promise<number>;
  /**
   * Troca OPEN → PAID só se ainda estiver OPEN (atômico): quem chega segundo
   * (PIX e cartão ao mesmo tempo) recebe false e não registra de novo.
   */
  claimPaid(id: string, data: Partial<PaymentLink>): Promise<boolean>;
  /**
   * Trava o link para cobrar um cartão (atômico): só se estiver OPEN e sem
   * outra cobrança de cartão em andamento (ou a trava venceu — `staleBefore`).
   */
  claimCardProcessing(id: string, now: Date, staleBefore: Date): Promise<boolean>;
  releaseCardProcessing(id: string): Promise<void>;
}
