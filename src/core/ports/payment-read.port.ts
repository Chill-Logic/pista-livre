/**
 * A customer as the payment provider (Asaas) knows it. Read-through: we never
 * mirror this — it's fetched live to show what exists on the provider side.
 */
export interface AsaasCustomerRef {
  id: string;
  name: string;
  document: string; // cpfCnpj (digits, as returned)
  email: string | null;
  phone: string | null;
}

/** Pix QR for an open charge: base64 PNG image + copy-and-paste payload. */
export interface PixQrCode {
  encodedImage: string;
  payload: string;
  expirationDate: string | null; // ISO datetime; null = no explicit expiry
}

/** A charge as it lives at the provider (Asaas). Read-through, never mirrored. */
export interface AsaasChargeRef {
  id: string;
  status: string; // raw Asaas status (PENDING/RECEIVED/CONFIRMED/OVERDUE/…)
  /**
   * Valor ATUAL da cobrança no provedor. ATENÇÃO: não é necessariamente o
   * principal — ao registrar recebimento em dinheiro por um valor menor, o
   * Asaas SOBRESCREVE este campo com o que foi recebido e move o original para
   * `originalValue`. Use `chargePrincipal()` para obter o principal.
   */
  value: number;
  /**
   * Valor original, preenchido pelo Asaas só quando `value` foi alterado
   * (recebimento parcial/em dinheiro, desconto). null = `value` já é o original.
   */
  originalValue: number | null;
  /**
   * Provider-computed accrued fine + interest (multa/juros). Asaas only fills
   * this once the charge is PAID late — it stays null for an unpaid overdue
   * charge, so we compute the accrual ourselves from finePercent/interestPercent
   * (below) when it's absent. Amount due today = `value + accrued surcharge`.
   */
  interestValue: number | null;
  /** Fine config normalized to a % of the charge (multa). null = none set. */
  finePercent: number | null;
  /** Monthly interest config as a % (juros ao mês). null = none set. */
  interestPercent: number | null;
  dueDate: string | null; // ISO date
  description: string | null;
  billingType: string | null; // PIX/BOLETO/CREDIT_CARD/UNDEFINED
  invoiceUrl: string | null;
  externalReference: string | null; // our rentalId, when linked
  paidDate: string | null; // settlement date (paymentDate), when paid
  /** When the customer paid (before it is credited) / card confirmation. */
  clientPaymentDate?: string | null;
  confirmedDate?: string | null;
  netValue: number | null; // net credited after fees, when paid
  /** Present only for open charges that can be paid by pix (fetched live). */
  pix?: PixQrCode | null;
}

/** A fiscal invoice (NFS-e) as it lives at the provider. Read-through. */
export interface AsaasInvoiceRef {
  id: string;
  status: string; // SCHEDULED/AUTHORIZED/CANCELED/ERROR/…
  value: number;
  serviceDescription: string | null;
  effectiveDate: string | null;
  pdfUrl: string | null;
  number: string | null;
  externalReference: string | null; // our rentalId, when emitted by us
}

/** Owner of a pix key, resolved via the provider's DICT lookup (read-through). */
export interface PixKeyOwner {
  key: string; // normalized key as the provider returns it
  ownerName: string;
  ownerDocument: string | null; // cpf/cnpj, masked by the provider
  bank: string | null; // financial institution name
}

/** A line in the provider's financial statement (extrato). Read-through. */
export interface AsaasTransaction {
  id: string;
  value: number;
  balance: number | null;
  date: string | null;
  type: string | null;
  description: string | null;
}

/**
 * Read-through port for the payment provider. Separate from PaymentGateway
 * (write, on-demand) so the composition root makes explicit what is queried
 * live vs. what we persist. Balance/statements will live here too.
 */
/**
 * Configuração de notificação do cliente NO PROVEDOR (uma por evento). É dado
 * dele, não nosso: lemos e escrevemos ao vivo (read-through), sem espelho —
 * mesma regra do saldo, extrato e NF.
 */
export interface AsaasNotification {
  id: string;
  /** PAYMENT_CREATED, PAYMENT_DUEDATE_WARNING, PAYMENT_OVERDUE… */
  event: string;
  enabled: boolean;
  /** "Para mim" (a empresa). */
  emailEnabledForProvider: boolean;
  smsEnabledForProvider: boolean;
  emailEnabledForCustomer: boolean;
  smsEnabledForCustomer: boolean;
  whatsappEnabledForCustomer: boolean;
  phoneCallEnabledForCustomer: boolean;
  /** Dias ANTES do vencimento (só faz sentido no aviso de vencimento). */
  scheduleOffset: number;
}

export interface PaymentReadPort {
  /**
   * Se o cliente do provedor está com TODAS as notificações de cobrança
   * desligadas (Asaas `notificationDisabled`, read-through).
   */
  customerNotificationsDisabled(asaasCustomerId: string): Promise<boolean>;
  /** Notificações configuradas para um cliente do provedor (read-through). */
  listCustomerNotifications(
    asaasCustomerId: string,
  ): Promise<AsaasNotification[]>;
  listCustomers(params?: {
    offset?: number;
    limit?: number;
  }): Promise<{ items: AsaasCustomerRef[]; hasMore: boolean }>;
  /** Charges of a provider customer, newest first (read-through). */
  listCustomerCharges(asaasCustomerId: string): Promise<AsaasChargeRef[]>;
  /**
   * All charges at the provider, paginated (for reconciliation/backfill). Each
   * item carries its provider customer id so we can map it locally.
   */
  listAllCharges(params?: {
    offset?: number;
    limit?: number;
    /** Only the charges with this exact externalReference (ours: `charge-reference.ts`). */
    externalReference?: string;
  }): Promise<{
    items: (AsaasChargeRef & { asaasCustomerId: string | null })[];
    hasMore: boolean;
  }>;
  /**
   * As taxas de cartão da conta no provedor (Asaas `GET /myAccount/fees`),
   * com promoção e antecipação. null = o provedor não respondeu.
   */
  getAccountCardFees(): Promise<import("../payment-links/provider-card-fees").ProviderAccountFees | null>;
  /** Pix QR for a charge, or null if it can't be paid by pix / on error. */
  getPixQrCode(chargeId: string): Promise<PixQrCode | null>;
  /**
   * Resolve a pix key's owner via DICT (to validate before paying). null when
   * the key can't be resolved (not found / invalid / transient error).
   */
  lookupPixKey(type: string, key: string): Promise<PixKeyOwner | null>;
  /** Fiscal invoices of a provider customer, newest first (read-through). */
  listCustomerInvoices(asaasCustomerId: string): Promise<AsaasInvoiceRef[]>;
  /** Current account balance at the provider. */
  getBalance(): Promise<number>;
  /**
   * Financial statement lines (extrato), newest first — paginated and optionally
   * filtered by period (ISO dates). Returns `hasMore` so the UI can page.
   */
  listTransactions(params?: {
    offset?: number;
    limit?: number;
    startDate?: string;
    finishDate?: string;
  }): Promise<{ items: AsaasTransaction[]; hasMore: boolean }>;
}
