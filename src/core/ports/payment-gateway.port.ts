import type { ProviderChargeSnapshot } from "../payments/asaas-charge-patch";

export type PaymentMethod = "PIX" | "BOLETO" | "CREDIT_CARD";

export interface CreateChargeInput {
  asaasCustomerId: string; // resolved via findOrCreateCustomer
  method: PaymentMethod;
  amount: number;
  dueDate: string; // ISO date
  description: string;
  externalReference?: string; // our rental id (omitted for avulsa)
  finePercent?: number; // multa (% do valor) após o vencimento
  interestPercent?: number; // juros (% ao mês) após o vencimento
  /**
   * PIX que nasce como BOLETO no provedor: no Asaas o boleto já traz o QR do
   * Pix, então o cliente escolhe (decisão do dono, 2026-11-16). Para nós a
   * forma continua "PIX". Fica de fora o aluguel da diária (boleto compensa em
   * 1–3 dias úteis e a diária pareceria atrasada).
   */
  withBoleto?: boolean;
}

/**
 * Cobrança no CARTÃO paga na hora (checkout do saldo devedor). O número e o CVV
 * passam direto para o provedor e NUNCA são gravados nem logados.
 */
export interface CreateCardChargeInput {
  asaasCustomerId: string;
  /** Total cobrado (com os juros do parcelamento). */
  totalValue: number;
  installments: number;
  dueDate: string; // ISO date
  description: string;
  /** NÃO é a locação: as parcelas não podem entrar no razão como aluguel. */
  externalReference: string;
  card: {
    holderName: string;
    number: string;
    expiryMonth: string;
    expiryYear: string;
    ccv: string;
  };
  holderInfo: {
    name: string;
    email: string;
    cpfCnpj: string;
    postalCode: string;
    addressNumber: string;
    phone: string;
  };
  remoteIp: string;
}

export interface CreateCardChargeResult {
  /** A 1ª parcela (ou a cobrança única). */
  externalId: string;
  /** O parcelamento no provedor, quando parcelado. */
  installmentId: string | null;
  status: string;
  last4: string | null;
  brand: string | null;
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
  /** Present so edits made at the provider (value/vencimento) reflect locally. */
  value?: number;
  dueDate?: string | null;
  /** When the charge was actually paid (settlement) — for inadimplência. */
  paidDate?: string | null;
  /** How much was received (may differ from value with fine/interest/discount). */
  paidValue?: number | null;
  /** Net value credited after Asaas fees (paidValue − fees). */
  netValue?: number | null;
  /** The charge as reported, for `asaasChargeToPaymentPatch` (same rule as the backfill). */
  charge: ProviderChargeSnapshot;
}

/**
 * Normalised view of a transfer (pix out) webhook — drives reimbursement state
 * to PAID/FAILED. The adapter produces it so the domain never parses provider
 * payloads.
 */
export interface TransferWebhookEvent {
  eventId: string;
  eventType: string;
  externalTransferId: string;
  status: string;
}

/**
 * Normalised view of a fiscal-invoice (NFS-e) webhook. We don't mirror invoices
 * (status comes via read-through), so this only drives a live-refresh of the NF
 * lists. `externalReference` is our rentalId when we emitted it.
 */
export interface InvoiceWebhookEvent {
  eventId: string;
  eventType: string;
  externalInvoiceId: string;
  status: string;
  externalReference?: string;
}

/**
 * An inbound webhook we recognise but do not act on (yet) — sub-events we don't
 * process. It is still acknowledged and audited (as IGNORED) so the provider's
 * delivery queue is never interrupted.
 */
export interface IgnoredWebhookEvent {
  eventId: string;
  eventType: string;
}

/**
 * Result of classifying a raw webhook. The adapter NEVER throws for event types
 * we simply don't handle — it returns `kind: "ignored"` so the handler can ACK
 * with 200. A non-2xx would make Asaas pause its entire delivery queue.
 */
export type ParsedWebhook =
  | { kind: "payment"; event: PaymentWebhookEvent }
  | { kind: "transfer"; event: TransferWebhookEvent }
  | { kind: "invoice"; event: InvoiceWebhookEvent }
  | { kind: "ignored"; event: IgnoredWebhookEvent };

/** Destination pix key kinds accepted by the provider transfer API. */
export type TransferPixKeyType = "CPF" | "CNPJ" | "EMAIL" | "PHONE" | "EVP";

/** A pix-out transfer request (reimbursement payout). */
export interface CreateTransferInput {
  value: number;
  pixKey: string;
  pixKeyType: TransferPixKeyType;
  description?: string;
  /**
   * Stable key to make the payout idempotent at the provider (Inter's
   * `x-id-idempotente`), so a retry never double-sends. We pass the
   * reimbursement id. Providers that don't support it (Asaas) ignore it.
   */
  idempotencyKey?: string;
}

/**
 * Outbound port for a payment provider (Asaas today).
 */
/**
 * Full customer payload we push to the provider. Sending the complete profile
 * (incl. address) matters because Asaas only issues a fiscal invoice (NF) when
 * the customer on its side is complete. `document` may be masked — the adapter
 * strips to digits.
 */
export interface AsaasCustomerData {
  name: string;
  document: string;
  email: string | null;
  phone: string | null;
  postalCode: string | null; // CEP
  address: string | null; // logradouro
  addressNumber: string | null;
  complement: string | null;
  province: string | null; // bairro
  /** Cópias de notificação (Asaas `additionalEmails`) — ex.: contato secundário. */
  additionalEmails?: string[];
}

/** O que o staff pode mudar numa notificação (o resto do objeto é do provedor). */
export interface NotificationUpdate {
  id: string;
  enabled: boolean;
  /** "Para mim" (a empresa). Ausente = não mexe. */
  emailEnabledForProvider?: boolean;
  smsEnabledForProvider?: boolean;
  emailEnabledForCustomer: boolean;
  smsEnabledForCustomer: boolean;
  whatsappEnabledForCustomer: boolean;
  phoneCallEnabledForCustomer: boolean;
  scheduleOffset: number;
}

export interface PaymentGateway {
  /**
   * Liga/desliga TODAS as notificações de cobrança do cliente no provedor
   * (Asaas `notificationDisabled`). É uma chave à parte das notificações por
   * evento: aplicar um modelo não a religa.
   */
  setCustomerNotificationsDisabled(asaasCustomerId: string, disabled: boolean): Promise<void>;
  /**
   * Regrava as notificações do cliente no provedor, em lote. Só por ação
   * explícita do staff — nada aqui é salvo ao clicar num toggle.
   */
  updateCustomerNotifications(
    asaasCustomerId: string,
    notifications: NotificationUpdate[],
  ): Promise<void>;
  /**
   * Resolve the provider-side customer id for a person, creating it only if one
   * does not already exist for that document (find-or-create by CPF/CNPJ). On
   * create we send the full profile so the customer is NF-ready. The caller
   * persists the returned id so we never recreate a customer per charge.
   */
  findOrCreateCustomer(data: AsaasCustomerData): Promise<{ id: string }>;
  /** Push our profile onto an existing provider customer (source of truth = us). */
  updateCustomer(asaasCustomerId: string, data: AsaasCustomerData): Promise<void>;
  createCharge(input: CreateChargeInput): Promise<CreateChargeResult>;
  /** Cobra no cartão na hora (aprovado ou recusado já na resposta). */
  createCardCharge(input: CreateCardChargeInput): Promise<CreateCardChargeResult>;
  /** Issue a service invoice (NFS-e) linked to the customer. */
  issueInvoice(input: {
    asaasCustomerId: string;
    serviceDescription: string;
    value: number;
    effectiveDate: string; // ISO date
    observations?: string;
    externalReference?: string; // our rentalId — ties the NF to a rental
  }): Promise<{ externalId: string; status: string; pdfUrl: string | null }>;
  /** Cancel an issued invoice (NFS-e) at the provider. */
  cancelInvoice(invoiceId: string): Promise<void>;
  /** Link an existing invoice to one of our rentals (sets externalReference). */
  setInvoiceExternalReference(
    invoiceId: string,
    externalReference: string,
  ): Promise<void>;
  /** Link an existing charge to one of our rentals (sets externalReference). */
  setChargeExternalReference(
    externalId: string,
    externalReference: string,
  ): Promise<void>;
  /** Update a charge at the provider (only non-paid charges can be updated). */
  updateCharge(
    externalId: string,
    input: { amount: number; dueDate: string; description?: string; finePercent?: number },
  ): Promise<CreateChargeResult>;
  /** Delete a charge at the provider (only non-paid charges can be deleted). */
  deleteCharge(externalId: string): Promise<void>;
  /** The charge's current description at the provider (to append a line to it). */
  chargeDescription?(externalId: string): Promise<string | null>;
  /**
   * Mark a charge as received OUTSIDE the provider ("recebido em dinheiro"):
   * o cliente pagou no nosso pix/conta. Informa QUANTO e QUANDO, para o
   * provedor parar de cobrar e os dois lados concordarem na liquidação.
   */
  receiveChargeInCash(
    externalId: string,
    input: {
      value: number;
      paidDate: string; // ISO date (YYYY-MM-DD)
      /** Avisar o cliente do recebimento. Default: não (já combinamos por fora). */
      notifyCustomer?: boolean;
    },
  ): Promise<{ status: string }>;
  /**
   * Fire a pix-out transfer (reimbursement payout) to a pix key. Debits the
   * provider account balance; the transfer webhook later settles the status.
   */
  createTransfer(
    input: CreateTransferInput,
  ): Promise<{ id: string; status: string }>;
  /** Verify authenticity and classify a raw inbound webhook request. */
  parseWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<ParsedWebhook>;
}
