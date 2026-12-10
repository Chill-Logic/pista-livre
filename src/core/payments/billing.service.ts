import {
  NotFoundError,
  NotRecordedError,
  ValidationError,
  isProviderUncertain,
} from "../shared/errors";
import { chargeReference, parseChargeReference, rentalIdOfReference } from "./charge-reference";
import { periodOn } from "../rentals/rate-segments";
import { onlyDigits } from "../shared/cpf";
import { todayCalendarInBrasilia } from "../shared/date";
import type { EventBus } from "../ports/event-bus.port";
import { type Customer, emergencyContactEmails } from "../customers/customer.entity";
import type { CustomerRepository } from "../customers/customer.repository";
import type { RentalRepository } from "../rentals/rental.repository";
import type {
  AsaasCustomerData,
  PaymentGateway,
  NotificationUpdate,
  PaymentMethod,
} from "../ports/payment-gateway.port";
import type {
  AsaasChargeRef,
  AsaasCustomerRef,
  AsaasNotification,
  AsaasInvoiceRef,
  AsaasTransaction,
  PaymentReadPort,
} from "../ports/payment-read.port";
import {
  DEFAULT_FINE_PERCENT,
  DEFAULT_INTEREST_PERCENT,
  MANUAL_PROVIDER,
  isManualPayment,
  isRentLike,
  isSurchargeFreeCharge,
  mapAsaasStatus,
  type ChargeChannel,
  type Payment,
  type PaymentPurpose,
  type PaymentStatus,
} from "./payment.entity";
import type { ChargeReservation, PaymentRepository } from "./payment.repository";
import {
  asaasChargeToPaymentPatch,
  importedChargePrincipal,
  snapshotOfChargeRef,
} from "./asaas-charge-patch";

/** A local customer that matches an Asaas one by CPF but isn't linked yet. */
export interface ReconcilableMatch {
  customerId: string;
  customerName: string;
  document: string;
  asaasCustomerId: string;
}

/** Provider billingType → our PaymentMethod (defaults to PIX). */
function billingTypeToMethod(billingType: string | null): PaymentMethod {
  if (billingType === "BOLETO") return "BOLETO";
  if (billingType === "CREDIT_CARD") return "CREDIT_CARD";
  return "PIX";
}

/** Map our Customer (source of truth) to the provider's customer payload. */
function toAsaasCustomerData(customer: Customer): AsaasCustomerData {
  return {
    name: customer.name,
    document: customer.document,
    email: customer.email,
    phone: customer.phone,
    postalCode: customer.zip,
    address: customer.addressLine,
    addressNumber: customer.addressNumber,
    complement: customer.complement,
    province: customer.neighborhood,
    // O contato de emergência recebe cópia da cobrança — segundo caminho para
    // quem sumiu, que é metade do trabalho de cobrar neste negócio.
    additionalEmails: emergencyContactEmails(customer.emergencyContacts),
  };
}

/** "Referente a" só quando difere do vencimento (igual = redundante, guarda null). */
function referenceDateOf(command: CreateChargeCommand): Date | null {
  const ref = command.referenceDate?.slice(0, 10);
  if (!ref || ref === command.dueDate.slice(0, 10)) return null;
  return new Date(`${ref}T00:00:00Z`);
}

export interface CreateChargeCommand {
  rentalId?: string | null; // null = cobrança avulsa (só cliente)
  customerId: string;
  method: PaymentMethod;
  amount: number; // quanto o cliente DEVE pagar
  dueDate: string; // quando DEVE pagar — ISO date (YYYY-MM-DD)
  purpose: PaymentPurpose;
  label?: string;
  description: string;
  /** Multa (% do valor) e juros (% ao mês) — default aplicado se ausente. */
  finePercent?: number;
  interestPercent?: number;
  /**
   * Canal de emissão. "asaas" (default) emite no gateway; "manual" registra a
   * cobrança só aqui — o cliente paga no nosso pix. É esta a chave que, no dia
   * em que a automação de aluguel precisar emitir sem tocar no Asaas, muda o
   * comportamento do job sem duplicar o fluxo.
   */
  channel?: ChargeChannel;
  /**
   * Aluguel: a vigência que a cobrança paga quando difere do vencimento —
   * ISO date (ex.: a diária do feriado 12/10 regerada para vencer no 13).
   */
  referenceDate?: string | null;
  /** O link de pagamento oferece cartão (juros por conta do pagador). Padrão: não. */
  acceptsCard?: boolean;
  /** No cartão, oferece parcelar (padrão: não, só à vista). */
  cardInstallments?: boolean;
  /** No cartão, repassa as taxas ao cliente (padrão: sim). */
  cardPassFees?: boolean;
  /** Com repasse: o a mais do parcelado e a antecipação (padrão: sim). */
  cardPassInstallmentFee?: boolean;
  cardPassAnticipation?: boolean;
  /** Multa/juros embutidos no valor (link do saldo devedor): não abatem aluguel. */
  surchargeIncluded?: number | null;
  /**
   * Aluguel: "Emitir mesmo assim" — uma segunda cobrança para um dia que já
   * tem a sua. Fica fora da deduplicação da série.
   */
  allowSameDay?: boolean;
  /** Só no canal manual: quanto já foi pago (ausente = segue em aberto). */
  paidValue?: number | null;
  /** Só no canal manual: quando foi pago — ISO date. */
  paidAt?: string | null;
}

/**
 * On-demand billing use-cases against the payment provider (Asaas). Charges,
 * pix and transfers are triggered by staff, never automated — so this service
 * holds the write-side orchestration. Read-through queries (balance, statements)
 * live in a separate read port.
 */
/**
 * PIX nascendo como boleto no Asaas (decisão do dono, 2026-11-16): a fatura
 * oferece Pix e boleto. Logo depois de criada, o QR do boleto pode levar uns
 * instantes para existir (o checkout pede para atualizar a página).
 */
const BOLETO_WITH_PIX = true;

/** Asaas takes up to 500 characters of description. */
const DESCRIPTION_MAX = 500;

/** The description with extra lines under it (e.g. the discounts), cut to what Asaas takes. */
export function withLines(description: string | undefined | null, lines: string[]): string | undefined {
  const all = [description?.trim(), ...lines].filter((l): l is string => !!l);
  return all.length ? all.join("\n").slice(0, DESCRIPTION_MAX) : undefined;
}

/** A discount owed on the next rent charge (late fee above the rule, etc.). */
export interface PendingRentDiscounts {
  /** The charge amount once they come off. */
  amount: number;
  lines: string[];
  items: { id: string; amount: number; reason: string }[];
}

/** One-off fees owed on the next rent charge (additional driver). */
export interface PendingRentFees {
  amount: number;
  lines: string[];
  driverIds: string[];
}

/** What else billing needs from the rest of the system (wired in the container). */
export interface BillingHooks {
  /**
   * A rent charge was born, changed or went away: redo the distribution of
   * the registered pix (that is how credit pays the next charge, and how a
   * changed charge gets re-settled). The ONE hook for every rent change.
   */
  onRentChargesChanged?: (rentalId: string) => Promise<void>;
  /** A charge became paid (e.g. its payment link becomes PAID). */
  onChargeSettled?: (paymentId: string) => Promise<void>;
  /** The rental's pending discounts, to come off a new rent charge. */
  rentDiscounts?: (rentalId: string, amount: number) => Promise<PendingRentDiscounts | null>;
  /** The rental's pending one-off fees, to be added to a new rent charge. */
  rentFees?: (rentalId: string) => Promise<PendingRentFees | null>;
  now?: () => Date;
}

/** A reserved charge older than this, not found at the provider, never got there. */
const SEND_PENDING_GRACE_MS = 15 * 60_000;

const round2 = (n: number) => Math.round(n * 100) / 100;
const isSettledStatus = (s: PaymentStatus) => s === "RECEIVED" || s === "CONFIRMED";

export class BillingService {
  constructor(
    private readonly gateway: PaymentGateway,
    private readonly customers: CustomerRepository,
    private readonly payments: PaymentRepository,
    private readonly reader: PaymentReadPort,
    private readonly events: EventBus,
    private readonly rentals: RentalRepository,
    private readonly hooks: BillingHooks = {},
  ) {}

  private now(): Date {
    return this.hooks.now?.() ?? new Date();
  }

  /** Every rent charge change goes through here (pix allocation is redone). */
  private async rentChargesChanged(payment: {
    purpose: string;
    rentalId: string | null;
  }): Promise<void> {
    if (isRentLike(payment.purpose) && payment.rentalId) {
      await this.hooks.onRentChargesChanged?.(payment.rentalId);
    }
  }

  private async chargeSettled(paymentId: string, status: PaymentStatus): Promise<void> {
    if (status === "RECEIVED" || status === "CONFIRMED") await this.hooks.onChargeSettled?.(paymentId);
  }

  /**
   * Read-through directory of Asaas customers plus the subset that has no local
   * counterpart (matched by CPF). Powers the unified Clientes screen: local rows
   * are tagged "em ambos" when their CPF is here, and `asaasOnly` are the ones to
   * import. Fetches the first page (100) of Asaas customers.
   */
  async getAsaasDirectory(): Promise<{
    asaasCustomers: AsaasCustomerRef[];
    asaasOnly: AsaasCustomerRef[];
    reconcilable: ReconcilableMatch[];
  }> {
    const { items } = await this.reader.listCustomers({ limit: 100 });
    const byCpf = new Map(items.map((i) => [onlyDigits(i.document), i]));
    const locals = await this.customers.findByDocuments(
      items.map((i) => i.document),
    );
    const localCpfs = new Set(locals.map((l) => onlyDigits(l.document)));

    const asaasOnly = items.filter(
      (i) => !localCpfs.has(onlyDigits(i.document)),
    );

    // Same person on both sides, not linked yet → surface it so staff can
    // reconcile with one click.
    const reconcilable = locals.flatMap((l) => {
      if (l.asaasCustomerId) return [];
      const ref = byCpf.get(onlyDigits(l.document));
      return ref
        ? [
            {
              customerId: l.id,
              customerName: l.name,
              document: l.document,
              asaasCustomerId: ref.id,
            },
          ]
        : [];
    });

    return { asaasCustomers: items, asaasOnly, reconcilable };
  }

  /**
   * Return the customer's Asaas id, linking on first use: reuse the stored
   * `asaasCustomerId` if present, otherwise find-or-create at the provider (by
   * CPF) and persist the link so we never recreate a customer per charge.
   */
  async resolveAsaasCustomerId(customerId: string): Promise<string> {
    const customer = await this.customers.findById(customerId);
    if (!customer) throw new NotFoundError("Cliente", customerId);
    if (customer.asaasCustomerId) return customer.asaasCustomerId;

    const { id } = await this.gateway.findOrCreateCustomer(
      toAsaasCustomerData(customer),
    );
    await this.customers.setAsaasCustomerId(customer.id, id);
    return id;
  }

  /**
   * Upsert our (source-of-truth) customer profile into Asaas: create+link if it
   * doesn't exist there yet, then push the full profile incl. address so Asaas
   * can issue NF (it requires a complete customer). Used on both create and edit
   * — creating locally creates on Asaas too (no lazy). Callers run it best-effort
   * so a provider outage never blocks the local write.
   */
  async pushCustomerToAsaas(customerId: string): Promise<void> {
    const asaasCustomerId = await this.resolveAsaasCustomerId(customerId);
    const customer = await this.customers.findById(customerId);
    if (!customer) return;
    await this.gateway.updateCustomer(
      asaasCustomerId,
      toAsaasCustomerData(customer),
    );
  }

  /**
   * Create a charge — at the provider, or only here (manual channel). The local
   * row is RESERVED first, in one transaction with the discounts/fees it takes
   * (so a failure never loses them nor takes them twice), and carries our id to
   * the provider in `externalReference` (`charge-reference.ts`): if the
   * provider's answer is lost, the row stays `sendPending` and the sync finds
   * the charge by that reference instead of billing again.
   */
  async createCharge(input: CreateChargeCommand): Promise<Payment> {
    const { command, reservation, feesIncluded } = await this.withRentExtras(input);
    if (!(command.amount > 0)) {
      throw new ValidationError("Informe quanto o cliente deveria pagar");
    }
    const payment =
      command.channel === MANUAL_PROVIDER
        ? await this.createManualCharge(command, reservation, feesIncluded)
        : await this.createGatewayCharge(command, reservation, feesIncluded);

    this.events.publish({
      type: "payment.created",
      payload: {
        rentalId: payment.rentalId,
        paymentId: payment.id,
        customerId: payment.customerId,
      },
    });
    await this.rentChargesChanged(payment);
    return payment;
  }

  /**
   * A rent charge of a rental takes its pending discounts ("Desconto referente
   * ao ...", one line each) and one-off fees ("Condutor adicional - FULANO"),
   * kept out of the rent in the ledger (`feesIncluded`). Read only: the taking
   * happens in the reservation. Errors are NOT swallowed - a charge without
   * the discount it owed would be worse than no charge (the job retries).
   */
  private async withRentExtras(input: CreateChargeCommand): Promise<{
    command: CreateChargeCommand;
    reservation: ChargeReservation | null;
    feesIncluded: number | null;
  }> {
    if (input.purpose !== "RENT" || !input.rentalId) {
      return { command: input, reservation: null, feesIncluded: null };
    }
    const discount = this.hooks.rentDiscounts ? await this.hooks.rentDiscounts(input.rentalId, input.amount) : null;
    const fees = this.hooks.rentFees ? await this.hooks.rentFees(input.rentalId) : null;
    if (!discount && !fees) return { command: input, reservation: null, feesIncluded: null };
    const amount = round2((discount?.amount ?? input.amount) + (fees?.amount ?? 0));
    const description =
      withLines(input.description, [...(discount?.lines ?? []), ...(fees?.lines ?? [])]) ?? input.description;
    return {
      command: { ...input, amount, description },
      reservation: {
        discounts: discount?.items ?? [],
        driverFeeIds: fees?.driverIds ?? [],
        creditDate: (input.referenceDate || input.dueDate).slice(0, 10),
      },
      feesIncluded: fees && fees.amount > 0 ? fees.amount : null,
    };
  }

  /**
   * Aluguel da SERIE ocupa o dia de vigencia (indice unico). "Emitir mesmo
   * assim" (`allowSameDay`) e as demais finalidades ficam fora.
   */
  private rentDayOf(command: CreateChargeCommand): Date | null {
    if (command.purpose !== "RENT" || !command.rentalId || command.allowSameDay) return null;
    const day = (command.referenceDate || command.dueDate).slice(0, 10);
    return new Date(`${day}T00:00:00Z`);
  }

  private async createGatewayCharge(
    command: CreateChargeCommand,
    reservation: ChargeReservation | null,
    feesIncluded: number | null,
  ): Promise<Payment> {
    const asaasCustomerId = await this.resolveAsaasCustomerId(command.customerId);
    const rentalId = command.rentalId ?? null;
    const { finePercent, interestPercent, dailyRent } =
      await this.surchargePercents(command);

    const reserved = await this.payments.reserve(
      {
        rentalId,
        customerId: command.customerId,
        provider: "asaas",
        externalId: null,
        externalReference: null,
        purpose: command.purpose,
        label: command.label ?? null,
        method: command.method,
        status: "PENDING",
        amount: command.amount,
        dueDate: new Date(command.dueDate),
        referenceDate: referenceDateOf(command),
        invoiceUrl: null,
        finePercent,
        interestPercent,
        acceptsCard: command.acceptsCard ?? false,
        cardInstallments: (command.acceptsCard ?? false) && (command.cardInstallments ?? false),
        cardPassFees: command.cardPassFees ?? true,
        cardPassInstallmentFee: command.cardPassInstallmentFee ?? true,
        cardPassAnticipation: command.cardPassAnticipation ?? false,
        ...(command.surchargeIncluded ? { surchargeIncluded: command.surchargeIncluded } : {}),
        ...(feesIncluded ? { feesIncluded } : {}),
        rentDay: this.rentDayOf(command),
        sendPending: true,
      },
      reservation,
    );
    const externalReference = chargeReference(rentalId, reserved.id);

    let result: { externalId: string; status: string; invoiceUrl?: string | null };
    try {
      result = await this.gateway.createCharge({
        asaasCustomerId,
        method: command.method,
        // PIX como boleto no Asaas (o boleto traz o Pix junto), menos a diaria.
        withBoleto: BOLETO_WITH_PIX && command.method === "PIX" && !dailyRent,
        amount: command.amount,
        dueDate: command.dueDate,
        description: command.description,
        externalReference,
        finePercent,
        interestPercent,
      });
    } catch (error) {
      if (!isProviderUncertain(error)) {
        // Refused: nothing exists at the provider - the reservation goes and
        // its discounts/fees return to pending.
        await this.payments.releaseReservation(reserved.id);
        throw error;
      }
      // Maybe created: ask the provider right away by our reference.
      const found = await this.findAtProvider(externalReference).catch(() => null);
      if (!found) {
        throw new NotRecordedError(
          'O Asaas não respondeu a tempo e a cobrança pode ter sido criada lá. Ela ficou reservada aqui: use "Sincronizar do Asaas" antes de emitir de novo.',
        );
      }
      result = { externalId: found.id, status: found.status, invoiceUrl: found.invoiceUrl };
    }

    // Asaas has it: if our write fails the row stays `sendPending` with the
    // reference, and the sync links it (never billed twice).
    const sent = result;
    return this.payments
      .confirmSent(reserved.id, {
        externalId: sent.externalId,
        externalReference,
        status: mapAsaasStatus(sent.status),
        invoiceUrl: sent.invoiceUrl ?? null,
      })
      .catch((error: unknown) => {
        console.error("[billing] charge created in Asaas but not confirmed here", sent.externalId, error);
        throw new NotRecordedError(
          "Cobrança criada no Asaas mas não registrada aqui — sincronize",
        );
      });
  }

  /** The provider charge carrying this exact externalReference (null = none). */
  private async findAtProvider(externalReference: string): Promise<AsaasChargeRef | null> {
    const { items } = await this.reader.listAllCharges({ externalReference, limit: 10 });
    return items.find((c) => c.externalReference === externalReference) ?? null;
  }

  /**
   * Multa/juros de uma emissão: o default da casa vale para TODA cobrança (a
   * automação de aluguel inclusive), salvo override — e o aluguel da diária
   * sai sem nenhum dos dois, mesmo que o form mande outro valor.
   */
  private async surchargePercents(
    command: CreateChargeCommand,
  ): Promise<{ finePercent: number; interestPercent: number; dailyRent: boolean }> {
    if (command.purpose === "RENT" && command.rentalId) {
      const rental = await this.rentals.findById(command.rentalId);
      if (rental) {
        // Periodicidade vigente NO VENCIMENTO (linha do tempo da locação): um
        // semanal que virou diária não leva multa nas diárias, e vice-versa.
        const period = command.dueDate
          ? periodOn(rental, new Date(`${command.dueDate}T00:00:00Z`))
          : rental.ratePeriod;
        if (isSurchargeFreeCharge(command.purpose, period)) {
          return { finePercent: 0, interestPercent: 0, dailyRent: true };
        }
      }
    }
    return {
      finePercent: command.finePercent ?? DEFAULT_FINE_PERCENT,
      interestPercent: command.interestPercent ?? DEFAULT_INTEREST_PERCENT,
      dailyRent: false,
    };
  }

  /**
   * Cobrança FORA do Asaas: o cliente paga direto no nosso pix/conta. Guarda os
   * mesmos quatro números de qualquer cobrança — quanto e quando DEVERIA pagar
   * (`amount`/`dueDate`), quanto e quando PAGOU (`paidValue`/`paidAt`) — para
   * que atraso, falta e inadimplência sejam medidos igual às do gateway.
   *
   * Nasce `RECEIVED` quando o pagamento já aconteceu (o caso comum: registro
   * retroativo) ou `PENDING` quando é só a obrigação lançada — e aí a baixa vem
   * depois, por `settleCharge`.
   */
  private async createManualCharge(
    command: CreateChargeCommand,
    reservation: ChargeReservation | null,
    feesIncluded: number | null,
  ): Promise<Payment> {
    if (!command.dueDate) {
      throw new ValidationError("Informe quando o cliente deveria pagar");
    }

    const paidValue = command.paidValue ?? null;
    const settled = paidValue != null && paidValue > 0;
    if (settled && !command.paidAt) {
      throw new ValidationError("Informe a data do pagamento");
    }
    // Garante que o cliente existe (e dá 404 limpo) sem criá-lo no Asaas: um
    // recebimento por fora não é motivo para subir ninguém ao gateway.
    const customer = await this.customers.findById(command.customerId);
    if (!customer) throw new NotFoundError("Cliente", command.customerId);

    const rentalId = command.rentalId ?? null;
    return this.payments.reserve({
      rentalId,
      customerId: command.customerId,
      provider: MANUAL_PROVIDER,
      externalId: null,
      externalReference: rentalId,
      purpose: command.purpose,
      label: command.label ?? null,
      method: command.method,
      status: settled ? "RECEIVED" : "PENDING",
      amount: command.amount,
      dueDate: new Date(command.dueDate),
      referenceDate: referenceDateOf(command),
      invoiceUrl: null,
      ...(command.surchargeIncluded ? { surchargeIncluded: command.surchargeIncluded } : {}),
      ...(feesIncluded ? { feesIncluded } : {}),
      rentDay: this.rentDayOf(command),
      // Mesma multa/juros das demais cobranças: o atraso de quem paga por fora
      // acumula igual ao de quem paga pelo Asaas. Só os dois percentuais — o
      // resto do retorno (ex.: `dailyRent`) não é coluna da tabela.
      ...(await this.surchargePercents(command).then(({ finePercent, interestPercent }) => ({
        finePercent,
        interestPercent,
      }))),
      ...(settled
        ? {
            paidValue,
            // Nada passou pelo gateway, então não há taxa retida: líquido = bruto.
            netValue: paidValue,
            paidAt: new Date(command.paidAt as string),
          }
        : {}),
    }, reservation);
  }

  /**
   * Dar baixa numa cobrança em aberto que o cliente pagou POR FORA (nosso pix).
   * Manual → só local. Do Asaas → "recebido em dinheiro" lá também, informando
   * quanto e quando, para a cobrança sair do fluxo do provedor e o cliente
   * parar de ser notificado. O valor original (`amount`/`dueDate`) fica
   * intacto: é a diferença entre ele e o recebido que vira atraso/falta.
   */
  async settleCharge(
    paymentId: string,
    input: { paidValue: number; paidAt: string; notifyCustomer?: boolean },
  ): Promise<void> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new NotFoundError("Cobrança", paymentId);
    if (payment.status === "RECEIVED" || payment.status === "CONFIRMED") {
      throw new ValidationError("Esta cobrança já está liquidada");
    }
    if (!(input.paidValue > 0)) {
      throw new ValidationError("Informe o valor recebido");
    }
    if (!input.paidAt) throw new ValidationError("Informe a data do recebimento");

    let status: PaymentStatus = "RECEIVED";
    if (payment.externalId) {
      const result = await this.gateway.receiveChargeInCash(payment.externalId, {
        value: input.paidValue,
        paidDate: input.paidAt,
        notifyCustomer: input.notifyCustomer ?? false,
      });
      status = mapAsaasStatus(result.status);
    }

    await this.payments.updateDetails(paymentId, {
      status,
      paidValue: input.paidValue,
      // Recebido fora do gateway: não há taxa retida, o líquido é o bruto.
      netValue: input.paidValue,
      paidAt: new Date(input.paidAt),
      // Baixa manual: deixa de ser da distribuição dos pix registrados.
      settledByReceipt: false,
    });

    this.events.publish({
      type: "payment.updated",
      payload: {
        rentalId: payment.rentalId,
        paymentId: payment.id,
        status,
        customerId: payment.customerId,
      },
    });
    await this.rentChargesChanged(payment);
    await this.chargeSettled(payment.id, status);
  }

  /**
   * Corrigir a baixa de uma cobrança manual já paga (data ou valor lançados
   * errado). Só a manual: ela não existe no gateway, então a liquidação é
   * só nossa. A do Asaas tem a baixa lá como fonte da verdade — mexer aqui
   * faria os dois lados discordarem até o próximo backfill desfazer.
   */
  async correctSettlement(
    paymentId: string,
    input: { paidValue: number; paidAt: string },
  ): Promise<void> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new NotFoundError("Cobrança", paymentId);
    if (!isManualPayment(payment)) {
      throw new ValidationError(
        "Só dá para corrigir o recebimento de cobrança fora do Asaas",
      );
    }
    if (payment.status !== "RECEIVED" && payment.status !== "CONFIRMED") {
      throw new ValidationError("Esta cobrança ainda não foi paga");
    }
    if (!(input.paidValue > 0)) {
      throw new ValidationError("Informe o valor recebido");
    }
    if (!input.paidAt) throw new ValidationError("Informe a data do recebimento");

    await this.payments.updateDetails(paymentId, {
      paidValue: input.paidValue,
      netValue: input.paidValue,
      paidAt: new Date(input.paidAt),
    });

    this.events.publish({
      type: "payment.updated",
      payload: {
        rentalId: payment.rentalId,
        paymentId: payment.id,
        status: payment.status,
        customerId: payment.customerId,
      },
    });
    await this.rentChargesChanged(payment);
  }

  /**
   * "Referente a": a vigência que uma cobrança de ALUGUEL paga, quando difere
   * do vencimento (a diária do feriado regerada para vencer no dia seguinte).
   * Corrigível a qualquer momento, mesmo paga — é só nosso, o Asaas não
   * conhece, então nada é propagado. Igual ao vencimento (ou vazio) volta a
   * null. Muda a qual dia/semana o pagamento pertence no extrato.
   */
  async setChargeReferenceDate(paymentId: string, referenceDate: string | null): Promise<void> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new NotFoundError("Cobrança", paymentId);
    if (!isRentLike(payment.purpose)) {
      throw new ValidationError("Só cobrança de aluguel tem vigência");
    }
    const ref = referenceDate?.slice(0, 10) || null;
    if (ref && !/^\d{4}-\d{2}-\d{2}$/.test(ref)) throw new ValidationError("Data inválida");
    const due = payment.dueDate ? new Date(payment.dueDate).toISOString().slice(0, 10) : null;
    await this.payments.updateDetails(paymentId, {
      referenceDate: ref && ref !== due ? new Date(`${ref}T00:00:00Z`) : null,
    });
    this.events.publish({
      type: "payment.updated",
      payload: {
        rentalId: payment.rentalId,
        paymentId: payment.id,
        status: payment.status,
        customerId: payment.customerId,
      },
    });
  }

  /** Uma cobrança nossa pelo id (autorização de anexo, telas de detalhe). */
  findPaymentById(id: string): Promise<Payment | null> {
    return this.payments.findById(id);
  }

  /** Cobranças por id — nomear as pastas do navegador de documentos. */
  paymentsByIds(ids: string[]): Promise<Payment[]> {
    return this.payments.byIds(ids);
  }

  /**
   * TODAS as cobranças nossas deste cliente (os dois canais). O read-through do
   * Asaas não conhece as manuais, e as do gateway não trazem o nosso id — então
   * as telas cruzam as duas fontes com esta.
   */
  listChargesForCustomer(customerId: string): Promise<Payment[]> {
    return this.payments.listByCustomer(customerId);
  }

  /**
   * As cobranças do cliente para a FICHA dele, com o pix (QR + copia e cola)
   * das que estão em aberto no Asaas — como a lista da locação. Sem isso a
   * ficha não oferecia "Copiar pix"/"QR code".
   */
  async listChargesForCustomerWithPix(customerId: string): Promise<Payment[]> {
    const charges = await this.payments.listByCustomer(customerId);
    return Promise.all(
      charges.map(async (c) => {
        const open = c.status === "PENDING" || c.status === "OVERDUE";
        if (!open || !c.externalId) return c;
        return { ...c, pix: await this.reader.getPixQrCode(c.externalId) };
      }),
    );
  }

  /**
   * Cobranças deste cliente que nunca passaram pelo gateway. O read-through do
   * Asaas não as conhece, então as telas que listam cobranças do cliente
   * (ficha e portal) mesclam esta fonte com a de lá.
   */
  listManualChargesForCustomer(customerId: string): Promise<Payment[]> {
    return this.payments.listByCustomer(customerId, {
      provider: MANUAL_PROVIDER,
    });
  }

  /**
   * Edit a charge on both sides (value/vencimento). Only non-paid charges can be
   * updated at Asaas. Edits coming FROM Asaas arrive via PAYMENT_UPDATED instead.
   */
  /** Liga/desliga o cartão no link de pagamento da cobrança (qualquer uma, em aberto). */
  async setAcceptsCard(
    paymentId: string,
    acceptsCard: boolean,
    /** Ausente = mantém; sem cartão, nunca parcela. */
    cardInstallments?: boolean,
    /** Ausente = mantém (as três partes do repasse). */
    pass: {
      fees?: boolean;
      installmentFee?: boolean;
      anticipation?: boolean;
    } = {},
  ): Promise<void> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new NotFoundError("Cobrança", paymentId);
    const updated = await this.payments.updateDetails(paymentId, {
      acceptsCard,
      ...(!acceptsCard
        ? { cardInstallments: false }
        : cardInstallments !== undefined
          ? { cardInstallments }
          : {}),
      ...(pass.fees !== undefined ? { cardPassFees: pass.fees } : {}),
      ...(pass.installmentFee !== undefined ? { cardPassInstallmentFee: pass.installmentFee } : {}),
      ...(pass.anticipation !== undefined ? { cardPassAnticipation: pass.anticipation } : {}),
    });
    this.events.publish({
      type: "payment.updated",
      payload: {
        rentalId: updated.rentalId,
        paymentId: updated.id,
        status: updated.status,
        customerId: updated.customerId,
      },
    });
  }

  /**
   * A cobrança foi paga no CARTÃO pelo link de pagamento: fica PAGA aqui, com o
   * valor que ela valia (sem os juros do cartão — esses são do pagador, não
   * aluguel), e é LIQUIDADA no Asaas como a baixa manual ("recebida em
   * dinheiro"): para de cobrar lá, e lá e aqui dizem o mesmo (o sincronizar
   * não a reabre). Nunca apagada. `providerSettled: false` = o dinheiro
   * entrou e está gravado aqui, mas a baixa no Asaas falhou (avise a equipe).
   */
  async settleByCard(
    paymentId: string,
    input: { paidValue: number; paidAt: Date },
  ): Promise<{ providerSettled: boolean }> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new NotFoundError("Cobrança", paymentId);
    let providerSettled = true;
    if (payment.externalId) {
      try {
        await this.gateway.receiveChargeInCash(payment.externalId, {
          value: input.paidValue,
          paidDate: todayCalendarInBrasilia(input.paidAt).toISOString().slice(0, 10),
          notifyCustomer: false,
        });
      } catch (error) {
        console.error("[billing] cartão pago, mas a baixa no Asaas falhou", payment.id, error);
        providerSettled = false;
      }
    }
    const updated = await this.payments.updateDetails(paymentId, {
      status: "RECEIVED",
      method: "CREDIT_CARD",
      paidValue: input.paidValue,
      netValue: input.paidValue,
      paidAt: input.paidAt,
    });
    this.events.publish({
      type: "payment.updated",
      payload: {
        rentalId: updated.rentalId,
        paymentId: updated.id,
        status: updated.status,
        customerId: updated.customerId,
      },
    });
    await this.rentChargesChanged(payment);
    return { providerSettled };
  }

  /** Multa/juros embutidos no valor de uma cobrança (link do saldo, quando ele muda). */
  async setSurchargeIncluded(paymentId: string, surchargeIncluded: number | null): Promise<void> {
    await this.payments.updateDetails(paymentId, { surchargeIncluded });
  }

  /** Lower (or change) the late fee of an open charge, here and at Asaas. */
  async updateChargeFine(paymentId: string, finePercent: number): Promise<void> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new NotFoundError("Cobrança", paymentId);
    if (payment.status !== "PENDING" && payment.status !== "OVERDUE") {
      throw new ValidationError("Só dá para mudar a multa de cobrança em aberto.");
    }
    if (payment.externalId) {
      await this.gateway.updateCharge(payment.externalId, {
        amount: payment.amount,
        dueDate: (payment.dueDate ?? new Date()).toISOString().slice(0, 10),
        finePercent,
      });
    } else if (!isManualPayment(payment)) {
      throw new ValidationError("Cobrança sem vínculo no Asaas");
    }
    await this.payments.updateDetails(paymentId, { finePercent });
    this.events.publish({
      type: "payment.updated",
      payload: { rentalId: payment.rentalId, paymentId: payment.id, status: payment.status, customerId: payment.customerId },
    });
  }

  async updateCharge(
    paymentId: string,
    input: { amount: number; dueDate: string; appendDescription?: string },
  ): Promise<void> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new NotFoundError("Cobrança", paymentId);
    if (!payment.externalId) {
      // A manual não existe no gateway — corrigir valor/vencimento é só aqui.
      if (!isManualPayment(payment)) {
        throw new ValidationError("Cobrança sem vínculo no Asaas");
      }
      await this.payments.updateDetails(paymentId, {
        amount: input.amount,
        dueDate: new Date(input.dueDate),
      });
      this.events.publish({
        type: "payment.updated",
        payload: {
          rentalId: payment.rentalId,
          paymentId: payment.id,
          status: payment.status,
          customerId: payment.customerId,
        },
      });
      // A baixa por pix registrado depende do valor/vencimento: refeita.
      await this.rentChargesChanged(payment);
      return;
    }

    const description = input.appendDescription
      ? withLines((await this.gateway.chargeDescription?.(payment.externalId)) ?? undefined, [input.appendDescription])
      : undefined;
    const result = await this.gateway.updateCharge(payment.externalId, {
      amount: input.amount,
      dueDate: input.dueDate,
      ...(description ? { description } : {}),
    });
    const status = mapAsaasStatus(result.status);
    await this.payments.updateDetails(paymentId, {
      amount: input.amount,
      dueDate: new Date(input.dueDate),
      status,
      invoiceUrl: result.invoiceUrl ?? null,
    });

    this.events.publish({
      type: "payment.updated",
      payload: {
        rentalId: payment.rentalId,
        paymentId: payment.id,
        status,
        customerId: payment.customerId,
      },
    });
    await this.rentChargesChanged(payment);
  }

  /**
   * Delete a charge on both sides: remove it at the provider (only non-paid
   * charges can be deleted) and locally, then notify live screens. Deletions
   * coming FROM Asaas arrive via the PAYMENT_DELETED webhook instead.
   */
  async deleteCharge(paymentId: string): Promise<void> {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new NotFoundError("Cobrança", paymentId);
    const paid =
      payment.status === "RECEIVED" || payment.status === "CONFIRMED";
    // Paga só se apaga quando é manual (lançamento nosso, sem gateway); a do
    // Asaas tem a baixa lá, e apagar aqui o backfill traria de volta.
    if (paid && !isManualPayment(payment)) {
      throw new ValidationError("Não é possível excluir cobrança já paga");
    }
    if (payment.externalId) {
      await this.gateway.deleteCharge(payment.externalId);
    }
    await this.payments.deleteById(payment.id);

    this.events.publish({
      type: "payment.deleted",
      payload: {
        rentalId: payment.rentalId,
        paymentId: payment.id,
        customerId: payment.customerId,
      },
    });
    await this.rentChargesChanged(payment);
  }

  /** Whether a RENT charge already exists for the rental on `dueDate` (dedup). */
  hasRentChargeOn(rentalId: string, dueDate: Date): Promise<boolean> {
    return this.payments.existsForRentalOnDate(rentalId, "RENT", dueDate);
  }

  /** Whether a charge of `purpose` already exists for the rental on `dueDate`. */
  hasChargeOn(
    rentalId: string,
    purpose: PaymentPurpose,
    dueDate: Date,
  ): Promise<boolean> {
    return this.payments.existsForRentalOnDate(rentalId, purpose, dueDate);
  }

  /** Most recent RENT charge dueDate for a rental (null = none). */
  /** A cobrança de aluguel mais recente (vencimento + valor original). */
  latestRentCharge(
    rentalId: string,
  ): Promise<{ dueDate: Date; amount: number } | null> {
    return this.payments.latestRentCharge(rentalId);
  }

  latestRentDueDate(rentalId: string): Promise<Date | null> {
    return this.payments.latestRentDueDate(rentalId);
  }

  /** Delinquency (inadimplência) metrics over our tracked charges. */
  getDelinquencyStats() {
    return this.payments.delinquencyStats();
  }

  /**
   * As cobranças em aberto que vencem HOJE ou já venceram — a fila de
   * recebimento. Vencido é por DATA (como na inadimplência): PENDING com
   * vencimento no passado entra sem esperar o Asaas virar OVERDUE. "Hoje" é o
   * dia de Brasília, não o relógio UTC do servidor: às 21h o sistema já estaria
   * listando as de amanhã.
   */
  listChargesToCollect() {
    return this.payments.listOpenDueUpTo(todayCalendarInBrasilia());
  }

  /**
   * Reconcile local charges with the provider: page through ALL Asaas charges
   * and upsert our Payment rows (status + settlement, by the same rule as the
   * webhook), so charges created in the Asaas panel (or before we tracked
   * them, or whose webhook we missed) show up in the metrics.
   *
   * - A charge born HERE whose answer was lost (`sendPending`) is found by our
   *   id in its externalReference and linked — it keeps the purpose, rental,
   *   discounts and fees it was reserved with (`recovered`). A reservation the
   *   provider never got (not listed, older than the grace period) is released
   *   and its discounts/fees return (`released`).
   * - Any other unknown charge is imported only when its externalReference
   *   points to one of our rentals; the rest is reported as skipped.
   */
  async backfillCharges(): Promise<{
    imported: number;
    updated: number;
    skipped: number;
    recovered: number;
    released: number;
  }> {
    let imported = 0;
    let updated = 0;
    let skipped = 0;
    let recovered = 0;
    const PAGE = 100;
    const pending = new Map((await this.payments.listSendPending()).map((p) => [p.id, p]));
    const rentChanged = new Set<string>();

    for (let offset = 0; ; offset += PAGE) {
      const { items, hasMore } = await this.reader.listAllCharges({
        offset,
        limit: PAGE,
      });

      for (const c of items) {
        // Same rule as the webhook: one function maps a provider charge.
        const snapshot = snapshotOfChargeRef(c);
        const patch = asaasChargeToPaymentPatch(snapshot);

        const existing = await this.payments.findByExternalId("asaas", c.id);
        if (existing) {
          const updatedRow = await this.payments.updateDetails(existing.id, patch);
          updated++;
          if (isRentLike(existing.purpose) && existing.rentalId) rentChanged.add(existing.rentalId);
          if (!isSettledStatus(existing.status)) await this.chargeSettled(updatedRow.id, updatedRow.status);
          continue;
        }

        // Born here, answer lost: link the reserved row (never a second one).
        const ref = parseChargeReference(c.externalReference);
        const reserved = ref.paymentId ? pending.get(ref.paymentId) : undefined;
        if (reserved && c.externalReference) {
          await this.payments.confirmSent(reserved.id, {
            externalId: c.id,
            externalReference: c.externalReference,
            status: patch.status,
            invoiceUrl: c.invoiceUrl ?? null,
          });
          await this.payments.updateDetails(reserved.id, patch);
          pending.delete(reserved.id);
          recovered++;
          if (isRentLike(reserved.purpose) && reserved.rentalId) rentChanged.add(reserved.rentalId);
          await this.chargeSettled(reserved.id, patch.status);
          continue;
        }

        // New charge → needs a rental (Payment.rentalId is required).
        const rentalId = rentalIdOfReference(c.externalReference);
        const rental = rentalId ? await this.rentals.findById(rentalId) : null;
        if (!rental) {
          skipped++;
          continue;
        }

        await this.payments.create({
          rentalId: rental.id,
          customerId: rental.customer.id,
          provider: "asaas",
          externalId: c.id,
          externalReference: c.externalReference,
          purpose: "OTHER", // unknown for charges born outside the system
          label: null,
          method: billingTypeToMethod(c.billingType),
          status: patch.status,
          // Never the mutated `value` (received for less / settled late).
          amount: importedChargePrincipal(snapshot),
          dueDate: c.dueDate ? new Date(c.dueDate) : null,
          invoiceUrl: c.invoiceUrl ?? null,
          // What the provider will charge — no house default invented on read.
          finePercent: patch.finePercent ?? null,
          interestPercent: patch.interestPercent ?? null,
          paidValue: patch.paidValue ?? null,
          netValue: patch.netValue ?? null,
          paidAt: patch.paidAt ?? null,
        });
        imported++;
      }

      if (!hasMore) break;
    }

    // The whole listing came back and these were not in it: the provider
    // never got them (past the grace period, a slow create had time to show).
    let released = 0;
    const cutoff = this.now().getTime() - SEND_PENDING_GRACE_MS;
    for (const p of pending.values()) {
      if (p.createdAt.getTime() > cutoff) continue;
      await this.payments.releaseReservation(p.id);
      released++;
      this.events.publish({
        type: "payment.deleted",
        payload: { rentalId: p.rentalId, paymentId: p.id, customerId: p.customerId },
      });
      if (isRentLike(p.purpose) && p.rentalId) rentChanged.add(p.rentalId);
    }

    for (const rentalId of rentChanged) await this.hooks.onRentChargesChanged?.(rentalId);
    return { imported, updated, skipped, recovered, released };
  }

  /**
   * Charges of a rental (the elo fino rows), with pix on open ones. Ordered so
   * the next charge to pay is on top: open (unpaid) first, most overdue among
   * them first; settled charges after, most recent first.
   */
  /** One of our charges, with the live pix while it's open (same as the list). */
  async getCharge(paymentId: string): Promise<Payment> {
    const c = await this.payments.findById(paymentId);
    if (!c) throw new NotFoundError("Cobrança", paymentId);
    const open = c.status === "PENDING" || c.status === "OVERDUE";
    if (!open || !c.externalId) return c;
    return { ...c, pix: await this.reader.getPixQrCode(c.externalId) };
  }

  /** The rental's charges as stored — no pix read from the provider. */
  listStoredChargesByRental(rentalId: string): Promise<Payment[]> {
    return this.payments.listByRental(rentalId);
  }

  async listChargesByRental(rentalId: string): Promise<Payment[]> {
    const charges = await this.payments.listByRental(rentalId);
    const enriched = await Promise.all(
      charges.map(async (c) => {
        const open = c.status === "PENDING" || c.status === "OVERDUE";
        if (!open || !c.externalId) return c;
        return { ...c, pix: await this.reader.getPixQrCode(c.externalId) };
      }),
    );

    const due = (d: Date | null) => (d ? d.getTime() : 0);
    return enriched.sort((a, b) => {
      const ao = a.status === "PENDING" || a.status === "OVERDUE";
      const bo = b.status === "PENDING" || b.status === "OVERDUE";
      if (ao !== bo) return ao ? -1 : 1;
      return ao ? due(a.dueDate) - due(b.dueDate) : due(b.dueDate) - due(a.dueDate);
    });
  }

  /**
   * Issue a fiscal invoice (NFS-e) for a customer — aggregated value, linked to
   * the (find-or-created) Asaas customer.
   */
  async issueInvoice(command: {
    customerId: string;
    rentalId?: string | null;
    serviceDescription: string;
    value: number;
    effectiveDate: string;
    observations?: string;
  }): Promise<{ externalId: string; status: string; pdfUrl: string | null }> {
    const asaasCustomerId = await this.resolveAsaasCustomerId(
      command.customerId,
    );
    return this.gateway.issueInvoice({
      asaasCustomerId,
      serviceDescription: command.serviceDescription,
      value: command.value,
      effectiveDate: command.effectiveDate,
      observations: command.observations,
      externalReference: command.rentalId ?? undefined,
    });
  }

  /** Cancel an issued invoice at the provider (read-through reflects the status). */
  cancelInvoice(invoiceId: string): Promise<void> {
    return this.gateway.cancelInvoice(invoiceId);
  }

  /**
   * React to an INVOICE_* webhook. We don't mirror invoices (status is
   * read-through), so this only re-publishes as a domain event to keep the NF
   * lists live (webhook → websocket). `externalReference` is our rentalId.
   */
  async syncFromInvoiceWebhook(event: {
    externalInvoiceId: string;
    status: string;
    externalReference?: string;
  }): Promise<void> {
    // Resolve the customer from the rental (externalReference) so the event can
    // be delivered only to that customer's socket room (not every customer).
    let customerId: string | null = null;
    const rentalId = event.externalReference ?? null;
    if (rentalId) {
      const rental = await this.rentals.findById(rentalId);
      customerId = rental?.customer.id ?? null;
    }

    this.events.publish({
      type: "invoice.updated",
      payload: {
        invoiceId: event.externalInvoiceId,
        status: event.status,
        rentalId,
        customerId,
      },
    });
  }

  /** Link an existing invoice to a rental (backfill externalReference). */
  linkInvoiceToRental(invoiceId: string, rentalId: string): Promise<void> {
    return this.gateway.setInvoiceExternalReference(invoiceId, rentalId);
  }

  /** Link an existing charge to a rental (backfill externalReference). */
  linkChargeToRental(chargeId: string, rentalId: string): Promise<void> {
    return this.gateway.setChargeExternalReference(chargeId, rentalId);
  }

  /** Current Asaas account balance (read-through). */
  getBalance(): Promise<number> {
    return this.reader.getBalance();
  }

  /** Asaas financial statement (extrato) — paginated + optional period. */
  listTransactions(params?: {
    offset?: number;
    limit?: number;
    startDate?: string;
    finishDate?: string;
  }): Promise<{ items: AsaasTransaction[]; hasMore: boolean }> {
    return this.reader.listTransactions(params);
  }

  /** Fiscal invoices of a customer AT ASAAS (read-through). */
  async listInvoicesForCustomer(customerId: string): Promise<AsaasInvoiceRef[]> {
    const customer = await this.customers.findById(customerId);
    if (!customer?.asaasCustomerId) return [];
    return this.reader.listCustomerInvoices(customer.asaasCustomerId);
  }

  /**
   * Notificações do cliente NO ASAAS (read-through). Vazio quando ele ainda não
   * foi vinculado — não há o que configurar antes de existir lá.
   */
  async listNotifications(customerId: string): Promise<AsaasNotification[]> {
    const customer = await this.customers.findById(customerId);
    if (!customer?.asaasCustomerId) return [];
    return this.reader.listCustomerNotifications(customer.asaasCustomerId);
  }

  /** Regrava as notificações do cliente (ação explícita do staff). */
  async updateNotifications(
    customerId: string,
    notifications: NotificationUpdate[],
  ): Promise<void> {
    const customer = await this.customers.findById(customerId);
    if (!customer?.asaasCustomerId) {
      throw new ValidationError(
        "Cliente ainda não vinculado ao Asaas — salve o cadastro para criá-lo lá.",
      );
    }
    await this.gateway.updateCustomerNotifications(
      customer.asaasCustomerId,
      notifications,
    );
  }

  /**
   * Charges of a customer AT ASAAS (read-through) — includes charges created
   * outside our system. Empty when the customer isn't linked to Asaas yet.
   */
  async listAsaasChargesForCustomer(
    customerId: string,
  ): Promise<AsaasChargeRef[]> {
    const customer = await this.customers.findById(customerId);
    if (!customer?.asaasCustomerId) return [];

    const charges = await this.reader.listCustomerCharges(
      customer.asaasCustomerId,
    );
    // Attach the pix QR to open charges so it can be shown inline. Amount math
    // (principal + multa/juros, paid vs. open) lives in `asaasChargeAmounts` so
    // it stays identical to the Payment-based screens.
    const enriched = await Promise.all(
      charges.map(async (c) => {
        const status = mapAsaasStatus(c.status);
        if (status !== "PENDING" && status !== "OVERDUE") return c;
        return { ...c, pix: await this.reader.getPixQrCode(c.id) };
      }),
    );

    // Order so the next charge to pay is always on top: open (unpaid) charges
    // first, most overdue among them first (oldest due date); settled charges
    // after, most recent first.
    const isOpen = (s: string) => {
      const st = mapAsaasStatus(s);
      return st === "PENDING" || st === "OVERDUE";
    };
    const due = (d: string | null) => (d ? Date.parse(d) : 0);
    return enriched.sort((a, b) => {
      const ao = isOpen(a.status);
      const bo = isOpen(b.status);
      if (ao !== bo) return ao ? -1 : 1;
      return ao ? due(a.dueDate) - due(b.dueDate) : due(b.dueDate) - due(a.dueDate);
    });
  }
}
