/**
 * Link público de pagamento do SALDO DEVEDOR de uma locação: o checkout nosso
 * (sem login) onde o locatário — ou quem tiver o link — paga por PIX ou cartão
 * parcelado. Decisões do dono (2026-11-16): vale 7 dias e a equipe renova; os
 * juros do parcelamento ficam com o pagador, nas mesmas taxas da Dalila.
 */

export type PaymentLinkStatus = "OPEN" | "PAID" | "CANCELED";
/** O que a tela mostra: OPEN vencido vira EXPIRED (derivado, nunca gravado). */
export type PaymentLinkState = PaymentLinkStatus | "EXPIRED";

export const PAYMENT_LINK_TTL_DAYS = 7;
/** Tentativas de cartão recusadas antes de o link travar o cartão (teste de cartão). */
export const MAX_FAILED_CARD_ATTEMPTS = 5;

/** Uma cobrança que o link agrupou (o retrato antes de removê-la). */
export interface GroupedCharge {
  paymentId: string;
  externalId: string | null;
  dueDate: string | null;
  amount: number;
  label: string | null;
  status: string;
}

/** BALANCE = o saldo devedor da locação; CHARGE = o link de UMA cobrança. */
export type PaymentLinkKind = "BALANCE" | "CHARGE";

export interface PaymentLink {
  id: string;
  token: string;
  kind: PaymentLinkKind;
  /** null no link de uma cobrança avulsa (sem locação). */
  rentalId: string | null;
  customerId: string;
  amount: number;
  description: string;
  /** A vigência que o pagamento quita (o início da conta), AAAA-MM-DD. */
  referenceDate: string;
  status: PaymentLinkStatus;
  /** null = não vence (link de cobrança: vale enquanto ela estiver em aberto). */
  expiresAt: Date | null;
  /** A cobrança (nossa `Payment`) que o link paga: o PIX do saldo ou a própria cobrança. */
  pixPaymentId: string | null;
  paidMethod: "PIX" | "CREDIT_CARD" | null;
  paidAt: Date | null;
  installments: number | null;
  grossAmount: number | null;
  cardExternalId: string | null;
  cardLast4: string | null;
  cardBrand: string | null;
  cardPaymentId: string | null;
  groupedCharges: GroupedCharge[];
  failedCardAttempts: number;
  renewCount: number;
  createdByUserId: string | null;
  canceledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function paymentLinkState(link: Pick<PaymentLink, "status" | "expiresAt">, now: Date): PaymentLinkState {
  if (link.status !== "OPEN") return link.status;
  if (!link.expiresAt) return "OPEN";
  return link.expiresAt.getTime() <= now.getTime() ? "EXPIRED" : "OPEN";
}

/** Fim do 7º dia a partir de `from` (renovar soma a partir de agora ou do vencimento, o que for depois). */
export function paymentLinkExpiry(from: Date): Date {
  return new Date(from.getTime() + PAYMENT_LINK_TTL_DAYS * 86_400_000);
}

// ─── juros do cartão (taxas da Dalila) ───────────────────────────────────────

/**
 * Faixa de taxa por número de parcelas. O pagamento à vista no cartão não
 * repassa taxa (como na Dalila); parcelado repassa o percentual da faixa e
 * R$ 0,49 por parcela.
 */
export interface CardFeeBand {
  /** Parcelas de/até (inclusive). */
  from: number;
  to: number;
  percent: number;
  fixedPerInstallment: number;
}

export const CARD_FEE_BANDS: readonly CardFeeBand[] = [
  { from: 1, to: 1, percent: 0, fixedPerInstallment: 0 },
  { from: 2, to: 6, percent: 3.49, fixedPerInstallment: 0.49 },
  { from: 7, to: 12, percent: 3.99, fixedPerInstallment: 0.49 },
];
export const MAX_CARD_INSTALLMENTS = 12;

/**
 * Antecipação embutida (% ao mês), como o Asaas cobra: uma taxa para o cartão à
 * vista e outra para o parcelado. 0 = não embute (padrão).
 */
export interface CardAnticipation {
  single: number;
  installments: number;
}
export const NO_ANTICIPATION: CardAnticipation = { single: 0, installments: 0 };

/**
 * Quanto a antecipação custa, em % do total, para N parcelas: cada parcela é
 * adiantada pelos meses que faltam para ela (a k-ésima, ~k meses), então a
 * média é (N + 1) ÷ 2 meses — 1 mês no à vista (o cartão cai em ~32 dias). O
 * Asaas conta por dia: é uma aproximação de centavos.
 */
export function anticipationPercent(
  installments: number,
  a: CardAnticipation = NO_ANTICIPATION,
): number {
  const rate = installments === 1 ? a.single : a.installments;
  return rate * ((installments + 1) / 2);
}

export interface CardInstallmentOption {
  installments: number;
  /** Total cobrado no cartão (saldo + juros do parcelamento). */
  total: number;
  /** Valor de cada parcela (a última absorve o centavo da divisão no Asaas). */
  perInstallment: number;
  /** O acréscimo: total − saldo. */
  interest: number;
}

const cents = (v: number) => Math.round(v * 100) / 100;
/** Arredonda PARA CIMA no centavo: o líquido nunca pode ficar abaixo do saldo. */
const ceilCents = (v: number) => Math.ceil(Math.round(v * 1e6) / 1e4) / 100;

/**
 * Quanto cobrar no cartão para o líquido dar o saldo: (saldo + fixo × parcelas)
 * ÷ (1 − taxa) — a conta da Dalila, no servidor. Arredonda para cima no
 * centavo para a taxa nunca comer o saldo.
 */
export function cardInstallmentOption(
  net: number,
  installments: number,
  bands: readonly CardFeeBand[] = CARD_FEE_BANDS,
  anticipation: CardAnticipation = NO_ANTICIPATION,
): CardInstallmentOption {
  if (!Number.isInteger(installments) || installments < 1) {
    throw new Error("Parcelas inválidas");
  }
  const band = bands.find((b) => installments >= b.from && installments <= b.to);
  if (!band) throw new Error(`Até ${bands[bands.length - 1].to} parcelas`);
  const percent = band.percent + anticipationPercent(installments, anticipation);
  if (percent >= 60) throw new Error("Taxas somadas altas demais");
  const total = ceilCents((net + band.fixedPerInstallment * installments) / (1 - percent / 100));
  return {
    installments,
    total,
    perInstallment: cents(total / installments),
    interest: cents(total - net),
  };
}

/** As opções de 1× até o máximo da tabela (a parcela mínima do Asaas é R$ 5). */
export function cardInstallmentOptions(
  net: number,
  bands: readonly CardFeeBand[] = CARD_FEE_BANDS,
  minInstallment = 5,
  anticipation: CardAnticipation = NO_ANTICIPATION,
): CardInstallmentOption[] {
  const max = bands[bands.length - 1].to;
  const options: CardInstallmentOption[] = [];
  for (let n = 1; n <= max; n += 1) {
    const option = cardInstallmentOption(net, n, bands, anticipation);
    if (n > 1 && option.perInstallment < minInstallment) break;
    options.push(option);
  }
  return options;
}
