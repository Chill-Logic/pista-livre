import type { PaymentMethod } from "../ports/payment-gateway.port";
import type { Payment, PaymentPurpose, PaymentStatus } from "./payment.entity";

export interface PaymentSummary {
  id: string;
  rentalId: string | null;
  customerId: string | null;
  status: PaymentStatus;
  purpose: PaymentPurpose;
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
  /** Always set (the rental's customer, or the avulsa's). */
  customerId: string;
  provider: string;
  externalId: string | null;
  externalReference: string | null;
  purpose: PaymentPurpose;
  label: string | null;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  dueDate: Date | null;
  /** Vigência paga, quando difere do vencimento (null = o vencimento). */
  referenceDate?: Date | null;
  invoiceUrl: string | null;
  finePercent: number | null;
  interestPercent: number | null;
  /** O link de pagamento oferece cartão (padrão: não). */
  acceptsCard?: boolean;
  /** No cartão, oferece parcelar (padrão: não, só à vista). */
  cardInstallments?: boolean;
  /** No cartão, repassa as taxas ao cliente (padrão: sim). */
  cardPassFees?: boolean;
  cardPassInstallmentFee?: boolean;
  cardPassAnticipation?: boolean;
  /** Multa/juros embutidos no valor (link do saldo devedor). */
  surchargeIncluded?: number | null;
  /** Taxas avulsas somadas ao valor (condutor adicional). */
  feesIncluded?: number | null;
  /** Aluguel da série: o dia de vigência (único por locação; null = fora do dedup). */
  rentDay?: Date | null;
  /** Reservada, ainda não confirmada pelo provedor. */
  sendPending?: boolean;
  /**
   * Liquidação já conhecida na criação — o caso do recebimento manual
   * retroativo ("pagou no nosso pix no dia X"). Nas cobranças do gateway isto
   * chega depois, pelo webhook.
   */
  paidValue?: number | null;
  netValue?: number | null;
  paidAt?: Date | null;
}

/**
 * Uma cobrança em aberto com DE QUEM ela é. A tela do Financeiro lista
 * cobranças de clientes diferentes de uma vez, então o nome e a locação têm que
 * vir na mesma consulta — senão é um N+1 só para escrever o cabeçalho da linha.
 */
export interface OpenCharge {
  payment: Payment;
  customerId: string | null;
  customerName: string;
  rentalCode: string | null;
}

/**
 * What a new rent charge takes with it, written in the SAME transaction as the
 * charge row (so nothing is taken without a charge, nor twice): the pending
 * discounts (each becomes a rent credit dated `creditDate`) and the pending
 * additional-driver fees.
 */
export interface ChargeReservation {
  discounts: { id: string; amount: number; reason: string }[];
  driverFeeIds: string[];
  /** yyyy-mm-dd: the charge's vigência (the rent credits' date). */
  creditDate: string;
}

export interface PaymentRepository {
  create(data: CreatePaymentData): Promise<Payment>;
  /**
   * Create the charge row and take its discounts/fees in one transaction.
   * Throws ConflictError (`isDuplicateRentCharge`) when the rental already has
   * a series rent charge for that day, or when a discount/fee was taken by a
   * concurrent emission.
   */
  reserve(data: CreatePaymentData, reservation: ChargeReservation | null): Promise<Payment>;
  /** The provider created it: link the provider id and clear `sendPending`. */
  confirmSent(
    id: string,
    data: { externalId: string; externalReference: string; status: PaymentStatus; invoiceUrl: string | null },
  ): Promise<Payment>;
  /** Undo a reservation that never reached the provider: the row goes and its discounts/fees return. */
  releaseReservation(id: string): Promise<void>;
  /** Reserved rows still waiting for the provider's confirmation. */
  listSendPending(): Promise<Payment[]>;
  listByRental(rentalId: string): Promise<Payment[]>;
  /**
   * Cobranças do cliente (nossas linhas), dele direto ou via locação.
   * `filter.provider` estreita o canal (ex.: só as manuais, que o read-through
   * do Asaas não conhece).
   */
  listByCustomer(
    customerId: string,
    filter?: { provider?: string },
  ): Promise<Payment[]>;
  findById(id: string): Promise<Payment | null>;
  /** Cobranças por id (nomear pastas no navegador de documentos). */
  byIds(ids: string[]): Promise<Payment[]>;
  /**
   * Whether a charge of `purpose` already exists for the rental on `dueDate` —
   * pela VIGÊNCIA (`referenceDate`, ou o vencimento quando não há): a diária
   * de 12 regerada para vencer no 13 ocupa o 12, não o 13.
   */
  existsForRentalOnDate(
    rentalId: string,
    purpose: PaymentPurpose,
    dueDate: Date,
  ): Promise<boolean>;
  /** Most recent RENT charge dueDate for a rental (null = none yet). */
  latestRentDueDate(rentalId: string): Promise<Date | null>;
  /**
   * A cobrança de aluguel mais recente: a vigência (`referenceDate ?? dueDate`)
   * e o valor ORIGINAL.
   */
  latestRentCharge(
    rentalId: string,
  ): Promise<{ dueDate: Date; amount: number } | null>;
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
      settledByReceipt?: boolean;
      referenceDate?: Date | null;
      acceptsCard?: boolean;
      cardInstallments?: boolean;
      cardPassFees?: boolean;
      finePercent?: number;
      interestPercent?: number;
      surchargeIncluded?: number | null;
      cardPassInstallmentFee?: boolean;
      cardPassAnticipation?: boolean;
      method?: PaymentMethod;
    },
  ): Promise<PaymentSummary>;
  deleteById(id: string): Promise<void>;
  /**
   * Cobranças NOSSAS ainda em aberto que vencem no dia informado (data de
   * calendário) OU já venceram antes dele, do vencimento mais recente ao mais
   * antigo. Mesmo recorte da inadimplência: só o que chegou ao provedor ou
   * nasceu manual, sem os clientes fora das métricas.
   */
  listOpenDueUpTo(day: Date): Promise<OpenCharge[]>;
  /** Aggregate delinquency metrics over our tracked charges. */
  delinquencyStats(): Promise<DelinquencyStats>;
}
