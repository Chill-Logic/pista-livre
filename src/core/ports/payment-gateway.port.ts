export type PaymentMethod = "PIX" | "BOLETO" | "CREDIT_CARD";

export interface CreateChargeInput {
  customer: { name: string; document: string; email: string };
  method: PaymentMethod;
  amount: number;
  dueDate: string; // ISO date
  description: string;
  externalReference: string; // our rental/payment id
}

export interface CreateChargeResult {
  externalId: string;
  status: string;
  invoiceUrl?: string;
}

/**
 * Normalised view of a payment provider webhook, produced by the provider
 * adapter so the domain never parses provider-specific payloads.
 */
export interface PaymentWebhookEvent {
  eventId: string;
  eventType: string;
  externalPaymentId: string;
  externalReference?: string;
  status: string;
}

/**
 * Outbound port for a payment provider (Asaas today).
 */
export interface PaymentGateway {
  createCharge(input: CreateChargeInput): Promise<CreateChargeResult>;
  /** Verify authenticity and parse a raw inbound webhook request. */
  parseWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): PaymentWebhookEvent;
}
