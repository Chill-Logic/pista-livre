import { randomBytes } from "node:crypto";
import type { BillingService } from "../payments/billing.service";
import { type Payment, paymentAmounts } from "../payments/payment.entity";
import type { PaymentGateway } from "../ports/payment-gateway.port";
import type { PixQrCode } from "../ports/payment-read.port";
import type { RentStatementReportService } from "../rentals/rent-statement-report.service";
import type { Rental } from "../rentals/rental.entity";
import type { RentalService } from "../rentals/rental.service";
import { todayCalendarInBrasilia } from "../shared/date";
import {
  ConflictError,
  NotFoundError,
  ProviderError,
  ValidationError,
  isProviderRefusal,
  isProviderUncertain,
} from "../shared/errors";
import {
  type CardAnticipation,
  type CardFeeBand,
  type CardInstallmentOption,
  type GroupedCharge,
  MAX_FAILED_CARD_ATTEMPTS,
  NO_ANTICIPATION,
  type PaymentLink,
  type PaymentLinkState,
  cardInstallmentOption,
  cardInstallmentOptions,
  paymentLinkExpiry,
  paymentLinkState,
} from "./payment-link.entity";
import type { PaymentLinkRepository } from "./payment-link.repository";
import { type UnchargedPeriod, unchargedPeriods } from "./uncharged-cycles";
import { type ProviderAccountFees, type ProviderCardFees, providerCardFees } from "./provider-card-fees";
import {
  cardAnticipationOrDefault,
  cardFeeBandsOrDefault,
  parseCardAnticipation,
  parseCardFeeBands,
  type CardFeeConfigRepository,
} from "./card-fee-config";

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const brDay = (d: Date) => isoDay(d).split("-").reverse().join("/");
const brlFmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brl = (n: number) => brlFmt.format(n).replace(/\u00a0/g, " ");
/** O Asaas não aceita cobrança abaixo de R$ 5. */
const MIN_PIX_AMOUNT = 5;

/**
 * Quanto vale a trava de "cartão sendo cobrado" no banco: o duplo clique em
 * "Pagar" (ou duas abas, ou dois processos) não vira duas cobranças. Passado
 * isso sem resposta, a trava é tida como morta.
 */
const CARD_PROCESSING_LEASE_MS = 3 * 60_000;

/** A notice to the team (bell/WhatsApp), when something needs a human. */
export type TeamAlert = (input: { title: string; body: string; url: string; dedupKey: string }) => Promise<void>;
const isOpenCharge = (p: Payment) => p.status === "PENDING" || p.status === "OVERDUE";
const isPaidCharge = (p: Payment) => p.status === "RECEIVED" || p.status === "CONFIRMED";

const PURPOSE_LABEL: Record<string, string> = {
  RENT: "Aluguel",
  CAUTION: "Caução",
  FINE: "Multa",
  OTHER: "Cobrança",
};

/** O que a equipe vê antes de gerar: o saldo e as cobranças que serão agrupadas. */
export interface PaymentLinkPreview {
  balance: number;
  charges: GroupedCharge[];
  /** O que está no saldo sem cobrança emitida (ex.: o último pedaço do mensal). */
  uncharged: UnchargedPeriod[];
  /**
   * Saldo − (cobranças listadas + sem cobrança): negativo = já pago em parte
   * (abate o que está listado); positivo = em aberto fora da lista. Com ele a
   * lista da prévia fecha no saldo.
   */
  adjustment: number;
  /** Multa e juros já corridos nas cobranças vencidas agrupadas (vão no link). */
  surcharge: number;
  /** O valor do link: saldo + multa/juros das vencidas. */
  total: number;
  openLink: PaymentLink | null;
}

/** O que a página pública mostra (o mínimo: LGPD). */
export interface PublicPaymentLink {
  state: PaymentLinkState;
  firstName: string;
  description: string;
  amount: number;
  /** null = não vence (link de cobrança). */
  expiresAt: Date | null;
  pix: PixQrCode | null;
  /** Vazio quando a cobrança não aceita cartão. */
  cardOptions: CardInstallmentOption[];
  cardBlocked: boolean;
  paidMethod: PaymentLink["paidMethod"];
  paidAt: Date | null;
  /**
   * O PIX não pôde ser lido agora (Asaas fora do ar): a página avisa e pede
   * para atualizar, em vez de sumir com o QR em silêncio. null = sem erro.
   */
  pixError: string | null;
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
 * Links públicos de pagamento (checkout nosso, sem login), de dois tipos:
 *
 * - BALANCE — o SALDO DEVEDOR da locação: o saldo vem do razão do servidor; cria
 *   a cobrança PIX no Asaas com esse valor (vence na validade do link, sem
 *   multa/juros, referente ao início da conta) e AGRUPA as cobranças de
 *   aluguel em aberto (retrato no link; removidas no Asaas, restauráveis). O
 *   "contar a partir de" é congelado antes. Vale 7 dias; renova e cancela.
 * - CHARGE — UMA cobrança do Asaas que já existe (qualquer uma, de onde vier):
 *   não vence, vale enquanto a cobrança estiver em aberto.
 *
 * Nos dois, o PIX é o da própria cobrança (`pixPaymentId`), e o CARTÃO só
 * aparece se a cobrança aceita cartão (`Payment.acceptsCard`, desligado por
 * padrão). Pago no cartão: o Asaas cobra o total COM juros numa cobrança à
 * parte (`externalReference = plink:<id>`, fora do razão); a NOSSA cobrança
 * fica paga no cartão com o valor dela (os juros não são aluguel) e a
 * original é LIQUIDADA no Asaas ("recebida em dinheiro", como a baixa
 * manual) para não seguir cobrando — nunca apagada.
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
    /** Nome do cliente (link de cobrança avulsa, sem locação). */
    private readonly customerName: ((id: string) => Promise<string | null>) | null = null,
    private readonly now: () => Date = () => new Date(),
    /** As taxas de cartão da conta no provedor (para o "você recebe"). */
    private readonly providerFees: (() => Promise<ProviderAccountFees | null>) | null = null,
    /** Aviso à equipe (sino/WhatsApp) quando algo precisa de alguém. */
    private readonly alert: TeamAlert | null = null,
  ) {}

  private async alertTeam(input: Parameters<TeamAlert>[0]): Promise<void> {
    if (!this.alert) return;
    await this.alert(input).catch((error) => console.error("[payment-link] aviso à equipe falhou", error));
  }

  private providerFeesCache: { at: number; value: ProviderCardFees | null } | null = null;

  /**
   * As taxas do Asaas para a tela (cache de 10 min: a prévia chama a cada
   * digitação). null = o Asaas não respondeu.
   */
  async providerCardFees(): Promise<ProviderCardFees | null> {
    if (!this.providerFees) return null;
    const nowMs = this.now().getTime();
    if (this.providerFeesCache && nowMs - this.providerFeesCache.at < 10 * 60_000) {
      return this.providerFeesCache.value;
    }
    const raw = await this.providerFees();
    const value = raw ? providerCardFees(raw, isoDay(todayCalendarInBrasilia(this.now()))) : null;
    this.providerFeesCache = { at: nowMs, value };
    return value;
  }

  // ─── juros do cartão (Configurações) ───────────────────────────────────────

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

  /** A antecipação embutida em vigor (0 = não embute). */
  async cardAnticipation(): Promise<CardAnticipation> {
    return cardAnticipationOrDefault(this.cardFees ? await this.cardFees.getAnticipation() : null);
  }

  /** Salva a antecipação (null ou zerada = não embute). Devolve a que vale. */
  async saveCardAnticipation(input: unknown | null): Promise<CardAnticipation> {
    if (!this.cardFees) throw new ValidationError("Configuração indisponível.");
    const value = input == null ? null : parseCardAnticipation(input);
    await this.cardFees.saveAnticipation(
      value && (value.single > 0 || value.installments > 0) ? value : null,
    );
    return this.cardAnticipation();
  }

  /**
   * Como o cartão desta cobrança é precificado — o que vai para o cliente:
   * - "repassar taxas": a taxa do cartão à vista (o % da faixa de 1× + o fixo);
   * - + "parcelamento": o que a faixa da parcela cobra a mais que o à vista;
   * - + "antecipação": a taxa de antecipação de Configurações.
   * Sem repasse, as mesmas parcelas a 0%: o cliente paga só o valor.
   */
  private async cardPricing(
    charge: Payment,
  ): Promise<[readonly CardFeeBand[], number, CardAnticipation]> {
    const bands = await this.cardFeeBands();
    const max = bands[bands.length - 1]?.to ?? 1;
    if (!charge.cardPassFees) {
      return [[{ from: 1, to: max, percent: 0, fixedPerInstallment: 0 }], 5, NO_ANTICIPATION];
    }
    const base = bands.find((b) => b.from <= 1 && 1 <= b.to)?.percent ?? 0;
    const effective = bands.map((b) => ({
      ...b,
      percent: charge.cardPassInstallmentFee ? b.percent : Math.min(b.percent, base),
    }));
    const anticipation = charge.cardPassAnticipation ? await this.cardAnticipation() : NO_ANTICIPATION;
    return [effective, 5, anticipation];
  }

  /** As faixas de juros do cartão em vigor (Configurações, ou a padrão). */
  async cardFeeBands(): Promise<readonly CardFeeBand[]> {
    return cardFeeBandsOrDefault(this.cardFees ? await this.cardFees.get() : null);
  }

  // ─── saldo devedor (BALANCE) ───────────────────────────────────────────────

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

  /**
   * Multa e juros já corridos (hoje) nas cobranças que o link agrupa: removê-las
   * não pode perdoar o atraso. A diária não tem (0%). Conta do servidor.
   */
  private surchargeOf(charges: Payment[]): number {
    const now = this.now();
    const total = charges.reduce((s, c) => s + paymentAmounts(c, now).surcharge, 0);
    return Math.round(total * 100) / 100;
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

  private openBalanceLinkOf(links: PaymentLink[]): PaymentLink | null {
    return links.find((l) => l.kind === "BALANCE" && l.status === "OPEN") ?? null;
  }

  async preview(rentalId: string): Promise<PaymentLinkPreview> {
    const rental = await this.rentals.getById(rentalId);
    const [model, charges, links] = await Promise.all([
      this.statements.buildModel(rentalId, { mode: "OLDEST", omitDebts: true }),
      this.billing.listStoredChargesByRental(rentalId),
      this.repo.listByRental(rentalId),
    ]);
    const groupable = this.groupable(rental, charges);
    const grouped = groupable.map((c) => this.snapshot(c));
    const surcharge = this.surchargeOf(groupable);
    const uncharged = unchargedPeriods(model.statement, charges);
    const listed = [...grouped, ...uncharged].reduce((s, item) => s + item.amount, 0);
    const adjustment = Math.round((model.statement.balance - listed) * 100) / 100;
    return {
      balance: model.statement.balance,
      charges: grouped,
      uncharged,
      adjustment: Math.abs(adjustment) < 0.01 ? 0 : adjustment,
      surcharge,
      total: Math.round((model.statement.balance + surcharge) * 100) / 100,
      openLink: this.openBalanceLinkOf(links),
    };
  }

  /** Os links de SALDO da locação (os de cada cobrança ficam na cobrança). */
  async listByRental(rentalId: string): Promise<PaymentLink[]> {
    return (await this.repo.listByRental(rentalId)).filter((l) => l.kind === "BALANCE");
  }

  async create(input: {
    rentalId: string;
    amount?: number | null;
    acceptsCard?: boolean;
    /** No cartão, oferece parcelar (padrão: só à vista). */
    cardInstallments?: boolean;
    /** No cartão, as taxas vão para o cliente (padrão: sim). */
    cardPassFees?: boolean;
    /** Com repasse: o a mais do parcelado e a antecipação (padrão: sim). */
    cardPassInstallmentFee?: boolean;
    cardPassAnticipation?: boolean;
    userId: string | null;
  }): Promise<PaymentLink> {
    const rental = await this.rentals.getById(input.rentalId);
    const links = await this.repo.listByRental(rental.id);
    if (this.openBalanceLinkOf(links)) {
      throw new ConflictError(
        "Esta locação já tem um link de pagamento aberto: renove ou cancele o atual antes de gerar outro.",
      );
    }
    const balance = await this.balanceOf(rental.id);
    const surcharge = this.surchargeOf(
      this.groupable(rental, await this.billing.listStoredChargesByRental(rental.id)),
    );
    const amount = Math.round((input.amount ?? balance + surcharge) * 100) / 100;
    // A parte do valor acima do saldo é multa/juros (até o que correu): não abate aluguel.
    const surchargeIncluded = Math.round(Math.min(surcharge, Math.max(0, amount - balance)) * 100) / 100;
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
      // Própria finalidade: paga aluguel, mas não é da série (não conta como
      // a última cobrança de aluguel nem ocupa um dia da automação).
      purpose: "BALANCE",
      label: "Saldo devedor",
      description,
      referenceDate,
      finePercent: 0,
      interestPercent: 0,
      surchargeIncluded: surchargeIncluded > 0 ? surchargeIncluded : null,
      acceptsCard: input.acceptsCard ?? false,
      cardInstallments: input.cardInstallments ?? false,
      cardPassFees: input.cardPassFees ?? true,
      cardPassInstallmentFee: input.cardPassInstallmentFee ?? true,
      cardPassAnticipation: input.cardPassAnticipation ?? false,
    });

    const charges = this.groupable(rental, await this.billing.listStoredChargesByRental(rental.id)).filter(
      (c) => c.id !== pix.id,
    );
    const grouped: GroupedCharge[] = [];
    const kept: Payment[] = [];
    for (const charge of charges) {
      try {
        await this.billing.deleteCharge(charge.id);
        grouped.push(this.snapshot(charge));
      } catch (error) {
        console.warn("[payment-link] não removeu a cobrança agrupada", charge.id, error);
        kept.push(charge);
      }
    }

    // A cobrança que não saiu segue cobrando sozinha: o link não pode cobrá-la
    // de novo. Sai do valor (com a multa/juros dela); se não sobra um PIX
    // válido, a geração falha inteira e a equipe resolve as que ficaram.
    let linkAmount = amount;
    if (kept.length > 0) {
      const now = this.now();
      const keptTotal = Math.round(kept.reduce((s, c) => s + paymentAmounts(c, now).amount, 0) * 100) / 100;
      const keptSurcharge = this.surchargeOf(kept);
      linkAmount = Math.round((amount - keptTotal) * 100) / 100;
      const list = kept
        .map((c) => `${c.label ?? PURPOSE_LABEL[c.purpose] ?? "Cobrança"}${c.dueDate ? ` de ${brDay(new Date(c.dueDate))}` : ""}`)
        .join(", ");
      if (linkAmount < MIN_PIX_AMOUNT) {
        await this.billing.deleteCharge(pix.id).catch((error) =>
          console.error("[payment-link] não removeu o PIX do link que falhou", pix.id, error),
        );
        await this.alertTeam({
          title: "Link de pagamento não gerado",
          body: `${rental.code}: não deu para tirar do Asaas ${list}. Remova lá e gere o link de novo.`,
          url: `/gestao/locacoes/${rental.id}`,
          dedupKey: `payment-link-failed:${rental.id}:${isoDay(now)}`,
        });
        throw new ConflictError(
          `Não deu para remover ${list} no Asaas, e sem ela(s) não sobra saldo para o link. Nada foi gerado: tente de novo.`,
        );
      }
      await this.billing.updateCharge(pix.id, { amount: linkAmount, dueDate: isoDay(expiresAt) });
      await this.billing.setSurchargeIncluded(
        pix.id,
        Math.max(0, Math.round((surchargeIncluded - keptSurcharge) * 100) / 100) || null,
      );
      await this.alertTeam({
        title: "Link de pagamento sem uma cobrança",
        body: `${rental.code}: ${list} não saiu do Asaas e segue em aberto; o link cobra ${brl(linkAmount)} (sem ela).`,
        url: `/gestao/locacoes/${rental.id}`,
        dedupKey: `payment-link-kept:${rental.id}:${isoDay(now)}`,
      });
    }

    return this.repo.create({
      kind: "BALANCE",
      referenceDate,
      token: randomBytes(24).toString("base64url"),
      rentalId: rental.id,
      customerId: rental.customer.id,
      amount: linkAmount,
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
    if (link.kind !== "BALANCE") throw new ConflictError("O link de uma cobrança não vence.");
    if (link.status !== "OPEN") throw new ConflictError("Só dá para renovar um link em aberto.");
    const current = link.expiresAt ?? this.now();
    const base = current > this.now() ? current : this.now();
    const expiresAt = paymentLinkExpiry(base);
    if (link.pixPaymentId) {
      await this.billing.updateCharge(link.pixPaymentId, { amount: link.amount, dueDate: isoDay(expiresAt) });
    }
    return this.repo.update(id, { expiresAt, renewCount: link.renewCount + 1 });
  }

  /** Cancela o link e remove a cobrança PIX (as agrupadas seguem removidas: o saldo continua no razão). */
  async cancel(id: string): Promise<PaymentLink> {
    const link = await this.get(id);
    if (link.kind !== "BALANCE") {
      throw new ConflictError("O link de uma cobrança some com ela: exclua a cobrança, se for o caso.");
    }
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

  // ─── link de UMA cobrança (CHARGE) ─────────────────────────────────────────

  /**
   * O link público de uma cobrança do Asaas (criado na 1ª vez que pedem, o
   * mesmo depois). A cobrança do saldo devolve o link do saldo.
   */
  async linkForCharge(paymentId: string, userId: string | null): Promise<PaymentLink> {
    const charge = await this.billing.findPaymentById(paymentId);
    if (!charge) throw new NotFoundError("Cobrança", paymentId);
    const existing = await this.repo.findByPixPaymentId(paymentId);
    if (existing && existing.status !== "CANCELED") return existing;
    if (!charge.externalId) {
      throw new ValidationError("Só cobrança do Asaas tem link de pagamento (esta é fora do Asaas).");
    }
    if (isPaidCharge(charge)) throw new ConflictError("Esta cobrança já foi paga.");
    if (!isOpenCharge(charge)) throw new ConflictError("Esta cobrança não está em aberto.");
    const customerId = charge.customerId;
    if (!customerId) throw new ValidationError("Cobrança sem cliente: vincule a um cliente antes.");
    return this.repo.create({
      kind: "CHARGE",
      token: randomBytes(24).toString("base64url"),
      rentalId: charge.rentalId,
      customerId,
      amount: charge.amount,
      description: charge.label ?? PURPOSE_LABEL[charge.purpose] ?? "Cobrança",
      referenceDate: isoDay(new Date(charge.referenceDate ?? charge.dueDate ?? this.now())),
      expiresAt: null,
      pixPaymentId: charge.id,
      groupedCharges: [],
      createdByUserId: userId,
    });
  }

  // ─── página pública ────────────────────────────────────────────────────────

  /** Token inexistente, link cancelado ou cobrança excluída dão a mesma resposta. */
  private async byToken(token: string): Promise<{ link: PaymentLink; rental: Rental | null; charge: Payment | null }> {
    const found = await this.repo.findByToken(token);
    if (!found || found.status === "CANCELED") throw new NotFoundError("Link de pagamento", token);
    const charge = found.pixPaymentId ? await this.billing.findPaymentById(found.pixPaymentId) : null;
    if (found.kind === "CHARGE" && !charge) throw new NotFoundError("Link de pagamento", token);
    const rental = found.rentalId ? await this.rentals.getById(found.rentalId) : null;
    // O link vira PAGO na mesma hora em que a cobrança é paga (webhook,
    // sincronizar ou baixa: `onPaymentUpdated`), não aqui na leitura.
    return { link: found, rental, charge };
  }

  /** O valor a pagar agora: o saldo (fixo) ou o devido hoje da cobrança (com multa/juros). */
  private amountDue(link: PaymentLink, charge: Payment | null): number {
    if (link.kind === "BALANCE" || !charge) return link.amount;
    return paymentAmounts(charge, this.now()).amount;
  }

  private async firstName(link: PaymentLink, rental: Rental | null): Promise<string> {
    const name = rental?.customer.name ?? (this.customerName ? await this.customerName(link.customerId) : null);
    return name?.trim().split(/\s+/)[0] ?? "";
  }

  async publicView(token: string): Promise<PublicPaymentLink> {
    const { link, rental, charge } = await this.byToken(token);
    const state = paymentLinkState(link, this.now());
    let pix: PixQrCode | null = null;
    let pixError: string | null = null;
    if (state === "OPEN" && link.pixPaymentId) {
      try {
        const withPix = await this.billing.getCharge(link.pixPaymentId);
        pix = (withPix as Payment & { pix?: PixQrCode | null }).pix ?? null;
      } catch (error) {
        // Visible, not swallowed: the page says the PIX did not load.
        console.error("[payment-link] PIX não carregou", link.id, error);
        pixError = "Não conseguimos carregar o PIX agora. Atualize a página em instantes.";
      }
    }
    const amount = state === "PAID" ? (charge?.paidValue ?? link.amount) : this.amountDue(link, charge);
    const description =
      link.kind === "BALANCE"
        ? `Saldo da locação ${rental?.code ?? ""}`.trim()
        : [
            link.description,
            rental ? `locação ${rental.code}` : null,
            charge?.dueDate ? `vence ${brDay(new Date(charge.dueDate))}` : null,
          ]
            .filter(Boolean)
            .join(" · ");
    return {
      state,
      firstName: await this.firstName(link, rental),
      description,
      amount,
      expiresAt: link.expiresAt,
      pix,
      cardOptions:
        state === "OPEN" && charge?.acceptsCard
          ? cardInstallmentOptions(amount, ...(await this.cardPricing(charge)))
              // Sem "aceitar parcelamento", só o cartão à vista.
              .filter((o) => charge.cardInstallments || o.installments === 1)
          : [],
      cardBlocked: link.failedCardAttempts >= MAX_FAILED_CARD_ATTEMPTS,
      paidMethod: link.paidMethod,
      paidAt: link.paidAt,
      pixError,
    };
  }

  async payWithCard(token: string, input: CardPaymentInput): Promise<PublicPaymentLink> {
    const found = await this.repo.findByToken(token);
    if (!found || found.status === "CANCELED") throw new NotFoundError("Link de pagamento", token);
    const now = this.now();
    // Trava NO BANCO antes de tocar no cartão: o segundo clique (outra aba,
    // outro processo) não passa daqui.
    const claimed = await this.repo.claimCardProcessing(
      found.id,
      now,
      new Date(now.getTime() - CARD_PROCESSING_LEASE_MS),
    );
    if (!claimed) {
      if (found.status === "PAID") throw new ConflictError("Este pagamento já foi feito.");
      throw new ConflictError("Já tem um pagamento em andamento neste link. Aguarde a resposta.");
    }
    let keepLock = false;
    try {
      return await this.chargeCard(token, input);
    } catch (error) {
      // Sem resposta da operadora: o cartão pode ter sido cobrado. A trava
      // fica até vencer (nada de cobrar de novo agora) e a equipe confere.
      if (isProviderUncertain(error)) {
        keepLock = true;
        await this.alertTeam({
          title: "Pagamento no cartão sem resposta",
          body: `O Asaas não respondeu ao cobrar o cartão do link ${found.description}. Confira no Asaas se a cobrança "plink:${found.id}" existe antes de o cliente tentar de novo.`,
          url: found.rentalId ? `/gestao/locacoes/${found.rentalId}` : `/gestao/clientes/${found.customerId}`,
          dedupKey: `card-uncertain:${found.id}`,
        });
        throw new ConflictError(
          "Não conseguimos confirmar o pagamento com a operadora. Não tente de novo agora: a locadora vai conferir e falar com você.",
        );
      }
      throw error;
    } finally {
      if (!keepLock) await this.repo.releaseCardProcessing(found.id);
    }
  }

  private async chargeCard(token: string, input: CardPaymentInput): Promise<PublicPaymentLink> {
    const { link, charge } = await this.byToken(token);
    const state = paymentLinkState(link, this.now());
    if (state === "PAID") throw new ConflictError("Este pagamento já foi feito.");
    if (state !== "OPEN") throw new ValidationError("Este link expirou. Peça um novo à locadora.");
    if (!charge?.acceptsCard) throw new ValidationError("Esta cobrança não aceita cartão. Pague por PIX.");
    if (input.installments > 1 && !charge.cardInstallments) {
      throw new ValidationError("Esta cobrança aceita só cartão à vista.");
    }
    if (link.failedCardAttempts >= MAX_FAILED_CARD_ATTEMPTS) {
      throw new ValidationError(
        "Muitas tentativas recusadas neste link. Pague por PIX ou fale com a locadora.",
      );
    }
    const amount = this.amountDue(link, charge);
    let option: CardInstallmentOption;
    try {
      const [bands, , anticipation] = await this.cardPricing(charge);
      option = cardInstallmentOption(amount, input.installments, bands, anticipation);
    } catch {
      throw new ValidationError("Número de parcelas inválido.");
    }

    const customerId = charge.customerId ?? link.customerId;
    const asaasCustomerId = await this.billing.resolveAsaasCustomerId(customerId);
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
      if (isProviderUncertain(error)) throw error;
      await this.repo.addFailedCardAttempt(link.id);
      if (isProviderRefusal(error)) {
        throw new ValidationError(`Pagamento recusado: ${(error as Error).message}`);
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
      cardPaymentId: charge.id,
    });
    if (!claimed) {
      // O PIX entrou no meio: o cartão foi cobrado à toa — a equipe estorna no Asaas.
      console.error("[payment-link] cartão aprovado com o link já pago", link.id, result.externalId);
      throw new ConflictError("Este pagamento já tinha sido feito. A locadora vai estornar o cartão.");
    }

    // A NOSSA cobrança fica paga no cartão pelo valor dela (sem os juros) e é
    // liquidada no Asaas ("recebida", como a baixa manual) para parar de
    // cobrar — a mesma baixa lá e aqui, então o sincronizar não a reabre.
    const { providerSettled } = await this.billing.settleByCard(charge.id, { paidValue: amount, paidAt });
    if (!providerSettled) {
      await this.alertTeam({
        title: "Cobrança paga no cartão segue aberta no Asaas",
        body: `${link.description}: o cliente pagou no cartão, mas a baixa no Asaas falhou. Dê baixa lá ("recebida em dinheiro", ${brl(amount)}) para ele não ser cobrado de novo.`,
        url: link.rentalId ? `/gestao/locacoes/${link.rentalId}` : `/gestao/clientes/${link.customerId}`,
        dedupKey: `card-settle:${charge.id}`,
      });
    }
    return this.publicView(token);
  }

  /** Evento de pagamento: a cobrança de um link foi paga (PIX) → o link vira PAGO. */
  async onPaymentUpdated(paymentId: string): Promise<void> {
    const link = await this.repo.findByPixPaymentId(paymentId);
    if (!link || link.status !== "OPEN") return;
    const charge = await this.billing.findPaymentById(paymentId);
    if (charge && isPaidCharge(charge) && charge.method !== "CREDIT_CARD") await this.markPaidByPix(link, charge);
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
