import { randomBytes } from "node:crypto";
import type { BillingService } from "../payments/billing.service";
import type { Payment } from "../payments/payment.entity";
import type { PaymentGateway } from "../ports/payment-gateway.port";
import type { PixQrCode } from "../ports/payment-read.port";
import type { RentStatementReportService } from "../rentals/rent-statement-report.service";
import type { Rental } from "../rentals/rental.entity";
import type { RentalService } from "../rentals/rental.service";
import { todayCalendarInBrasilia } from "../shared/date";
import { ConflictError, NotFoundError, ProviderError, ValidationError } from "../shared/errors";
import {
  type CardInstallmentOption,
  type GroupedCharge,
  MAX_FAILED_CARD_ATTEMPTS,
  type PaymentLink,
  type PaymentLinkState,
  cardInstallmentOption,
  cardInstallmentOptions,
  paymentLinkExpiry,
  paymentLinkState,
} from "./payment-link.entity";
import type { PaymentLinkRepository } from "./payment-link.repository";
import {
  cardFeeBandsOrDefault,
  parseCardFeeBands,
  type CardFeeConfigRepository,
} from "./card-fee-config";
import type { CardFeeBand } from "./payment-link.entity";

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Links com cartão sendo cobrado AGORA (um processo só no Railway): o duplo
 * clique em "Pagar" não pode virar duas cobranças. No globalThis porque o
 * Next carrega o módulo em mais de um grafo.
 */
const cardInFlight: Set<string> = ((globalThis as { __plCardInFlight?: Set<string> }).__plCardInFlight ??=
  new Set<string>());
const isOpenCharge = (p: Payment) => p.status === "PENDING" || p.status === "OVERDUE";
const isPaidCharge = (p: Payment) => p.status === "RECEIVED" || p.status === "CONFIRMED";

/** O que a equipe vê antes de gerar: o saldo e as cobranças que serão agrupadas. */
export interface PaymentLinkPreview {
  balance: number;
  charges: GroupedCharge[];
  openLink: PaymentLink | null;
}

/** O que a página pública mostra (o mínimo: LGPD). */
export interface PublicPaymentLink {
  state: PaymentLinkState;
  firstName: string;
  description: string;
  amount: number;
  expiresAt: Date;
  pix: PixQrCode | null;
  cardOptions: CardInstallmentOption[];
  cardBlocked: boolean;
  paidMethod: PaymentLink["paidMethod"];
  paidAt: Date | null;
}

export interface CardPaymentInput {
  installments: number;
  card: { holderName: string; number: string; expiryMonth: string; expiryYear: string; ccv: string };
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

/**
 * Cobrar o SALDO DEVEDOR de uma locação por um link público (checkout nosso):
 *
 * - Gerar: o saldo vem do razão do servidor (o mesmo do extrato); cria a
 *   cobrança PIX no Asaas com esse valor (vence na validade do link, sem
 *   multa/juros) e AGRUPA as cobranças de aluguel em aberto — guarda o retrato
 *   delas e as remove (no Asaas a remoção é restaurável). O "contar a partir
 *   de" é congelado antes, para remover a 1ª cobrança nunca mover a conta.
 * - PIX: pago pelo QR, o webhook dá a baixa na cobrança e o link vira PAGO.
 * - Cartão: formulário nosso → o Asaas cobra na hora com o total COM juros
 *   (`cardInstallmentOption`). As parcelas do Asaas levam `externalReference`
 *   do link (não da locação): não entram no razão; quem abate o aluguel é um
 *   registro local do SALDO (os juros não são aluguel nem adiantamento). A
 *   cobrança PIX é removida.
 */
export class PaymentLinkService {
  constructor(
    private readonly repo: PaymentLinkRepository,
    private readonly rentals: RentalService,
    private readonly billing: BillingService,
    private readonly gateway: PaymentGateway,
    private readonly statements: RentStatementReportService,
    /** A tabela de juros do cartão de Configurações (sem ela, a padrão). */
    private readonly cardFees: CardFeeConfigRepository | null = null,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Salva a tabela de Configurações (null = volta à padrão). Devolve a que vale. */
  async saveCardFeeBands(input: unknown | null): Promise<readonly CardFeeBand[]> {
    if (!this.cardFees) throw new ValidationError("Configuração indisponível.");
    await this.cardFees.save(input == null ? null : parseCardFeeBands(input));
    return this.cardFeeBands();
  }

  /** Se a tabela em vigor é a padrão (ninguém mudou). */
  async cardFeeBandsAreDefault(): Promise<boolean> {
    return !this.cardFees || (await this.cardFees.get()) == null;
  }

  /** As faixas de juros do cartão em vigor (Configurações, ou a padrão). */
  async cardFeeBands(): Promise<readonly CardFeeBand[]> {
    return cardFeeBandsOrDefault(this.cardFees ? await this.cardFees.get() : null);
  }

  /** O saldo do razão (o mesmo do extrato e da `situacao_do_aluguel`). */
  private async balanceOf(rentalId: string): Promise<number> {
    const model = await this.statements.buildModel(rentalId, { mode: "OLDEST", omitDebts: true });
    return model.statement.balance;
  }

  private groupable(rental: Rental, charges: Payment[]): Payment[] {
    const today = todayCalendarInBrasilia(this.now());
    const ended = rental.endDate != null && new Date(rental.endDate) <= today;
    return charges.filter(
      (c) =>
        c.purpose === "RENT" &&
        isOpenCharge(c) &&
        (ended || (c.dueDate != null && new Date(c.dueDate) <= today)),
    );
  }

  private snapshot(c: Payment): GroupedCharge {
    return {
      paymentId: c.id,
      externalId: c.externalId,
      dueDate: c.dueDate ? isoDay(new Date(c.dueDate)) : null,
      amount: c.amount,
      label: c.label,
      status: c.status,
    };
  }

  private openLinkOf(links: PaymentLink[]): PaymentLink | null {
    return links.find((l) => l.status === "OPEN") ?? null;
  }

  async preview(rentalId: string): Promise<PaymentLinkPreview> {
    const rental = await this.rentals.getById(rentalId);
    const [balance, charges, links] = await Promise.all([
      this.balanceOf(rentalId),
      this.billing.listStoredChargesByRental(rentalId),
      this.repo.listByRental(rentalId),
    ]);
    return {
      balance,
      charges: this.groupable(rental, charges).map((c) => this.snapshot(c)),
      openLink: this.openLinkOf(links),
    };
  }

  listByRental(rentalId: string): Promise<PaymentLink[]> {
    return this.repo.listByRental(rentalId);
  }

  async create(input: { rentalId: string; amount?: number | null; userId: string | null }): Promise<PaymentLink> {
    const rental = await this.rentals.getById(input.rentalId);
    const links = await this.repo.listByRental(rental.id);
    const open = this.openLinkOf(links);
    if (open) {
      throw new ConflictError(
        "Esta locação já tem um link de pagamento aberto: renove ou cancele o atual antes de gerar outro.",
      );
    }
    const balance = await this.balanceOf(rental.id);
    const amount = Math.round((input.amount ?? balance) * 100) / 100;
    if (!(amount > 0)) throw new ValidationError("Não há saldo devedor para cobrar nesta locação.");

    // Congela o início da conta: remover a 1ª cobrança de aluguel não pode
    // mudar o "contar a partir de" (e com ele o saldo). E a cobrança do saldo
    // fica REFERENTE a esse início: conta na hora em que for paga (pelo
    // vencimento só contaria depois da validade) e nunca ocupa o dia de hoje,
    // que o robô do aluguel usa para não emitir em dobro.
    const model = await this.statements.buildModel(rental.id, { mode: "OLDEST", omitDebts: true });
    const referenceDate = isoDay(new Date(model.statement.from));
    if (!rental.rentReconcileFrom) {
      await this.rentals.setRentReconcileFrom(rental.id, referenceDate);
    }

    const expiresAt = paymentLinkExpiry(this.now());
    const description = `SALDO DEVEDOR · ${rental.code} · ${rental.vehicle.brand} ${rental.vehicle.model} ${rental.vehicle.plate}`;
    // 1º a cobrança PIX: se o Asaas falhar, nada foi removido.
    const pix = await this.billing.createCharge({
      rentalId: rental.id,
      customerId: rental.customer.id,
      method: "PIX",
      amount,
      dueDate: isoDay(expiresAt),
      purpose: "RENT",
      label: "Saldo devedor",
      description,
      referenceDate,
      finePercent: 0,
      interestPercent: 0,
    });

    const charges = this.groupable(rental, await this.billing.listStoredChargesByRental(rental.id)).filter(
      (c) => c.id !== pix.id,
    );
    const grouped: GroupedCharge[] = [];
    for (const charge of charges) {
      try {
        await this.billing.deleteCharge(charge.id);
        grouped.push(this.snapshot(charge));
      } catch (error) {
        // Uma que não saiu fica na locação (a equipe vê e resolve); o link segue.
        console.warn("[payment-link] não removeu a cobrança agrupada", charge.id, error);
      }
    }

    return this.repo.create({
      referenceDate,
      token: randomBytes(24).toString("base64url"),
      rentalId: rental.id,
      customerId: rental.customer.id,
      amount,
      description,
      expiresAt,
      pixPaymentId: pix.id,
      groupedCharges: grouped,
      createdByUserId: input.userId,
    });
  }

  /** Mais 7 dias, contados de agora ou do vencimento atual (o que for depois). */
  async renew(id: string): Promise<PaymentLink> {
    const link = await this.get(id);
    if (link.status !== "OPEN") throw new ConflictError("Só dá para renovar um link em aberto.");
    const base = link.expiresAt > this.now() ? link.expiresAt : this.now();
    const expiresAt = paymentLinkExpiry(base);
    if (link.pixPaymentId) {
      await this.billing.updateCharge(link.pixPaymentId, { amount: link.amount, dueDate: isoDay(expiresAt) });
    }
    return this.repo.update(id, { expiresAt, renewCount: link.renewCount + 1 });
  }

  /** Cancela o link e remove a cobrança PIX (as agrupadas seguem removidas: o saldo continua no razão). */
  async cancel(id: string): Promise<PaymentLink> {
    const link = await this.get(id);
    if (link.status !== "OPEN") throw new ConflictError("Este link não está mais em aberto.");
    if (link.pixPaymentId) {
      const pix = await this.billing.findPaymentById(link.pixPaymentId);
      if (pix && isPaidCharge(pix)) {
        await this.markPaidByPix(link, pix);
        throw new ConflictError("O PIX deste link já foi pago.");
      }
      if (pix) await this.billing.deleteCharge(pix.id);
    }
    return this.repo.update(id, { status: "CANCELED", canceledAt: this.now() });
  }

  async get(id: string): Promise<PaymentLink> {
    const link = await this.repo.findById(id);
    if (!link) throw new NotFoundError("Link de pagamento", id);
    return link;
  }

  // ─── página pública ────────────────────────────────────────────────────────

  /** Token inexistente e link cancelado dão a mesma resposta (não confirma que existiu). */
  private async byToken(token: string): Promise<{ link: PaymentLink; rental: Rental }> {
    const link = await this.repo.findByToken(token);
    if (!link || link.status === "CANCELED") throw new NotFoundError("Link de pagamento", token);
    const rental = await this.rentals.getById(link.rentalId);
    return { link: await this.syncPix(link), rental };
  }

  /** O PIX pode ter sido pago e o evento ainda não ter chegado: confere na leitura. */
  private async syncPix(link: PaymentLink): Promise<PaymentLink> {
    if (link.status !== "OPEN" || !link.pixPaymentId) return link;
    const pix = await this.billing.findPaymentById(link.pixPaymentId);
    if (pix && isPaidCharge(pix)) return (await this.markPaidByPix(link, pix)) ?? link;
    return link;
  }

  async publicView(token: string): Promise<PublicPaymentLink> {
    const { link, rental } = await this.byToken(token);
    const state = paymentLinkState(link, this.now());
    let pix: PixQrCode | null = null;
    if (state === "OPEN" && link.pixPaymentId) {
      const charge = await this.billing.getCharge(link.pixPaymentId).catch(() => null);
      pix = (charge as (Payment & { pix?: PixQrCode | null }) | null)?.pix ?? null;
    }
    return {
      state,
      firstName: rental.customer.name.trim().split(/\s+/)[0] ?? "",
      description: `Saldo da locação ${rental.code}`,
      amount: link.amount,
      expiresAt: link.expiresAt,
      pix,
      cardOptions: state === "OPEN" ? cardInstallmentOptions(link.amount, await this.cardFeeBands()) : [],
      cardBlocked: link.failedCardAttempts >= MAX_FAILED_CARD_ATTEMPTS,
      paidMethod: link.paidMethod,
      paidAt: link.paidAt,
    };
  }

  async payWithCard(token: string, input: CardPaymentInput): Promise<PublicPaymentLink> {
    const found = await this.repo.findByToken(token);
    if (found && cardInFlight.has(found.id)) {
      throw new ConflictError("Já tem um pagamento em andamento neste link. Aguarde a resposta.");
    }
    if (found) cardInFlight.add(found.id);
    try {
      return await this.chargeCard(token, input);
    } finally {
      if (found) cardInFlight.delete(found.id);
    }
  }

  private async chargeCard(token: string, input: CardPaymentInput): Promise<PublicPaymentLink> {
    const { link, rental } = await this.byToken(token);
    const state = paymentLinkState(link, this.now());
    if (state === "PAID") throw new ConflictError("Este saldo já foi pago.");
    if (state !== "OPEN") throw new ValidationError("Este link expirou. Peça um novo à locadora.");
    if (link.failedCardAttempts >= MAX_FAILED_CARD_ATTEMPTS) {
      throw new ValidationError(
        "Muitas tentativas recusadas neste link. Pague por PIX ou fale com a locadora.",
      );
    }
    let option: CardInstallmentOption;
    try {
      option = cardInstallmentOption(link.amount, input.installments, await this.cardFeeBands());
    } catch {
      throw new ValidationError("Número de parcelas inválido.");
    }

    const asaasCustomerId = await this.billing.resolveAsaasCustomerId(rental.customer.id);
    const today = isoDay(todayCalendarInBrasilia(this.now()));
    let result;
    try {
      result = await this.gateway.createCardCharge({
        asaasCustomerId,
        totalValue: option.total,
        installments: option.installments,
        dueDate: today,
        description: `${link.description} · cartão ${option.installments}×`,
        externalReference: `plink:${link.id}`,
        card: input.card,
        holderInfo: input.holderInfo,
        remoteIp: input.remoteIp,
      });
    } catch (error) {
      await this.repo.addFailedCardAttempt(link.id);
      if (error instanceof Error && "code" in error && (error as { code: string }).code === "PROVIDER_ERROR") {
        throw new ValidationError(`Pagamento recusado: ${error.message}`);
      }
      throw error;
    }
    if (result.status !== "CONFIRMED" && result.status !== "RECEIVED") {
      await this.repo.addFailedCardAttempt(link.id);
      throw new ValidationError("O cartão não foi aprovado. Confira os dados ou tente outro cartão.");
    }

    const paidAt = this.now();
    const claimed = await this.repo.claimPaid(link.id, {
      paidMethod: "CREDIT_CARD",
      paidAt,
      installments: option.installments,
      grossAmount: option.total,
      cardExternalId: result.installmentId ?? result.externalId,
      cardLast4: result.last4,
      cardBrand: result.brand,
    });
    if (!claimed) {
      // O PIX entrou no meio: o cartão foi cobrado à toa — a equipe estorna no Asaas.
      console.error("[payment-link] cartão aprovado com o link já pago", link.id, result.externalId);
      throw new ConflictError("Este saldo já tinha sido pago. A locadora vai estornar o cartão.");
    }

    // O que abate o aluguel: o SALDO (sem os juros), registrado aqui.
    const settlement = await this.billing.createCharge({
      rentalId: rental.id,
      customerId: rental.customer.id,
      method: "CREDIT_CARD",
      amount: link.amount,
      dueDate: today,
      purpose: "RENT",
      label: `Saldo devedor · cartão ${option.installments}×`,
      referenceDate: link.referenceDate,
      description: `${link.description} · pago no cartão ${option.installments}× (link de pagamento)`,
      channel: "manual",
      paidValue: link.amount,
      paidAt: today,
      finePercent: 0,
      interestPercent: 0,
    });
    await this.repo.update(link.id, { cardPaymentId: settlement.id });
    if (link.pixPaymentId) {
      await this.billing.deleteCharge(link.pixPaymentId).catch((error) =>
        console.warn("[payment-link] não removeu o PIX do link pago no cartão", link.id, error),
      );
    }
    return this.publicView(token);
  }

  /** Evento de pagamento: a cobrança PIX de um link foi paga → o link vira PAGO. */
  async onPaymentUpdated(paymentId: string): Promise<void> {
    const link = await this.repo.findByPixPaymentId(paymentId);
    if (!link || link.status !== "OPEN") return;
    const pix = await this.billing.findPaymentById(paymentId);
    if (pix && isPaidCharge(pix)) await this.markPaidByPix(link, pix);
  }

  private async markPaidByPix(link: PaymentLink, pix: Payment): Promise<PaymentLink | null> {
    const claimed = await this.repo.claimPaid(link.id, {
      paidMethod: "PIX",
      paidAt: pix.paidAt ?? this.now(),
    });
    return claimed ? this.repo.findById(link.id) : null;
  }
}

export { ProviderError };
