import type { PaymentMethod } from "../ports/payment-gateway.port";
import type { AsaasChargeRef, PixQrCode } from "../ports/payment-read.port";
import { calendarPartsInBrasilia } from "../shared/date";

export const PAYMENT_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "RECEIVED",
  "OVERDUE",
  "REFUNDED",
  "FAILED",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** What a charge is for. Mirrors the Prisma enum; kept in the domain too. */
export const PAYMENT_PURPOSES = [
  "CAUTION",
  "RENT",
  "FINE",
  "DAMAGES",
  "SETTLEMENT",
  "CLAIM",
  "OTHER",
  "BALANCE",
] as const;

export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

/**
 * Finalidades que a equipe emite à mão. `BALANCE` (a cobrança do link do saldo
 * devedor) só nasce pelo link.
 */
export const ISSUABLE_PAYMENT_PURPOSES = PAYMENT_PURPOSES.filter((p) => p !== "BALANCE");

/**
 * Cobrança que PAGA aluguel: a da série (`RENT`) e a do link do saldo devedor
 * (`BALANCE`, que paga aluguel em atraso). Use onde se conta dinheiro de
 * aluguel (pago, cobrado, NF do mês); a SÉRIE (última cobrança, dedup por dia,
 * próxima a vencer na automação) olha só `RENT`.
 */
export function isRentLike(purpose: string): boolean {
  return purpose === "RENT" || purpose === "BALANCE";
}

/**
 * Default late fee (multa, % of the charge) and monthly interest (juros, % ao
 * mês) applied to EVERY generated charge. Editable per charge in the UI; the
 * automated flows (rent billing) fall back to these. The contract clause reads
 * the SAME numbers ({{rental.finePercent}}/{{rental.interestPercent}}), so the
 * contract and the charge never disagree.
 *
 * 2% since 21/11/2026 (owner's decision): the CDC caps the late fee at 2% in a
 * company → person relationship; it was 10% until then.
 */
export const DEFAULT_FINE_PERCENT = 2;
export const DEFAULT_INTEREST_PERCENT = 1;

/** The late-fee rules, as the screen (Configurações › Regras de cobrança) and the AI show them. */
export const LATE_FEE_RULES = {
  finePercent: DEFAULT_FINE_PERCENT,
  interestPercentPerMonth: DEFAULT_INTEREST_PERCENT,
  from: "a partir do primeiro dia de atraso, juros calculados por dia",
  dailyRentExempt: true,
  notes: [
    "Aluguel na diária não tem multa nem juros (o valor da diária já embute o atraso).",
    "O que é pago a mais numa diária vira adiantamento; no semanal e mensal, o que passa do valor de uma cobrança paga com atraso é multa/juros.",
    "Cada cobrança guarda a multa e os juros com que foi emitida: cobranças antigas podem ter outra taxa.",
  ],
} as const;

/**
 * Aluguel na DIÁRIA não tem multa nem juros: o valor da diária já embute o
 * risco do atraso (é bem maior que o equivalente no semanal). Regra da casa,
 * vale para toda emissão — form, parcelado, automação.
 */
export function isSurchargeFreeCharge(
  purpose: string,
  ratePeriod: string | null | undefined,
): boolean {
  return purpose === "RENT" && ratePeriod === "DAILY";
}

/**
 * A cobrança foi emitida SEM multa/juros (ex.: diária). Lido da própria
 * cobrança, não da locação: uma locação que já foi semanal tem cobranças
 * antigas com multa de verdade, e a periodicidade de hoje não diz nada delas.
 * Ausente (null) = desconhecida (importada sem os percentuais): não é tratada
 * como livre de multa.
 */
export function isSurchargeFreePayment(p: {
  finePercent: number | null;
  interestPercent: number | null;
}): boolean {
  return p.finePercent === 0 && p.interestPercent === 0;
}

/**
 * `provider` de uma cobrança que NUNCA passou pelo gateway: o cliente paga (ou
 * pagou) direto no nosso pix/conta. Vive só no nosso banco — sem externalId,
 * sem pix gerado, sem webhook — mas com os mesmos quatro números das outras
 * (quanto/quando deveria pagar, quanto/quando pagou), para entrar nas métricas
 * de pagamento e inadimplência como qualquer cobrança do Asaas.
 */
export const MANUAL_PROVIDER = "manual";

/** Canal de emissão de uma cobrança: pelo gateway ou fora dele. */
export type ChargeChannel = "asaas" | "manual";

export function isManualPayment(p: { provider: string }): boolean {
  return p.provider === MANUAL_PROVIDER;
}

/** A payment (charge) as the domain sees it. `amount` is a plain number. */
export interface Payment {
  id: string;
  rentalId: string | null;
  provider: string;
  externalId: string | null;
  externalReference: string | null;
  purpose: PaymentPurpose;
  label: string | null;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  dueDate: Date | null;
  /**
   * Aluguel: a vigência que a cobrança paga, quando difere do vencimento (ex.:
   * a diária do feriado regerada para vencer no dia seguinte). null = o
   * próprio vencimento. Só local — o Asaas não conhece.
   */
  referenceDate: Date | null;
  invoiceUrl: string | null;
  customerId: string | null;
  finePercent: number | null;
  interestPercent: number | null;
  paidValue: number | null;
  netValue: number | null;
  paidAt: Date | null;
  /**
   * A baixa veio da distribuição dos pix registrados na locação
   * (`RentReceipt`), não de baixa manual — e é refeita a cada pix lançado ou
   * excluído. Corrigir/excluir à mão não vale para essas.
   */
  settledByReceipt: boolean;
  /** O link de pagamento oferece cartão (juros por conta do pagador). */
  acceptsCard: boolean;
  /** No cartão, o link oferece parcelar (senão, só à vista). */
  cardInstallments: boolean;
  /** No cartão, as taxas vão para o cliente (desligado = a empresa absorve). */
  cardPassFees: boolean;
  /** Com repasse: o a mais do parcelado sobre o à vista também vai para o cliente. */
  cardPassInstallmentFee: boolean;
  /** Com repasse: a taxa de antecipação também vai para o cliente. */
  cardPassAnticipation: boolean;
  /** Multa/juros embutidos no valor (link do saldo): não abatem aluguel. */
  surchargeIncluded?: number | null;
  /** Taxas avulsas somadas ao valor (condutor adicional): não são aluguel. */
  feesIncluded?: number | null;
  /**
   * Reservada aqui e ainda sem resposta do provedor (timeout ao emitir): não
   * tem externalId; o "Sincronizar do Asaas" confirma ou libera.
   */
  sendPending?: boolean;
  createdAt: Date;
  /** Transient (read-through): pix QR for open charges, attached on read. */
  pix?: PixQrCode | null;
}

const DAY_MS = 86_400_000;

/**
 * Accrued fine + interest (multa/juros) a charge has picked up by `now`, from
 * the same config we send to the provider. Mirrors how Asaas charges an overdue
 * pix/boleto (the provider doesn't expose the running total for unpaid charges):
 * a one-time fine when overdue, plus monthly interest prorated per day late.
 *
 * O atraso é contado em DIAS DE CALENDÁRIO DE BRASÍLIA: `dueDate` é uma data de
 * calendário (meia-noite UTC) e "hoje" tem que ser o dia do locatário, não o do
 * servidor. Lendo o dia em UTC, toda cobrança que vence hoje passava a acumular
 * multa às 21h de Brasília — três horas antes de estar atrasada. Vence hoje =
 * ainda em dia; multa e juros começam no dia SEGUINTE ao vencimento.
 */
export function accruedSurcharge(
  value: number,
  dueDate: Date | string | null,
  finePercent: number | null | undefined,
  interestMonthlyPercent: number | null | undefined,
  now: Date = new Date(),
): number {
  if (!dueDate) return 0;
  const due = new Date(dueDate);
  const dueUtc = Date.UTC(
    due.getUTCFullYear(),
    due.getUTCMonth(),
    due.getUTCDate(),
  );
  const today = calendarPartsInBrasilia(now);
  const nowUtc = Date.UTC(today.year, today.month - 1, today.day);
  const daysLate = Math.floor((nowUtc - dueUtc) / DAY_MS);
  if (daysLate <= 0) return 0;
  const fine = value * ((finePercent ?? 0) / 100);
  const interest =
    value * ((interestMonthlyPercent ?? 0) / 100) * (daysLate / 30);
  // Truncate (not round) the cents to mirror how Asaas accrues the surcharge —
  // matches the pix to the cent in the common case and never overstates what's
  // owed. Best-effort: the provider doesn't expose the running total for unpaid
  // charges, so this local accrual is what we show until interestValue is set.
  return Math.floor((fine + interest) * 100) / 100;
}

/**
 * Translate a provider-specific status string into our domain PaymentStatus.
 * Keeps provider vocabulary out of the rest of the system.
 */
/**
 * Principal de uma cobrança do provedor.
 *
 * O Asaas sobrescreve `value` quando a cobrança é recebida por um valor
 * diferente (ex.: "recebido em dinheiro" de R$ 500 numa cobrança de R$ 531,25)
 * e guarda o original em `originalValue`. Ler `value` cru faz o principal
 * "encolher" para o valor pago — e aí a diferença que o cliente ainda deve
 * desaparece do sistema.
 */
export function chargePrincipal(charge: {
  value: number;
  originalValue?: number | null;
}): number {
  return charge.originalValue ?? charge.value;
}

export function mapAsaasStatus(raw: string): PaymentStatus {
  switch (raw.toUpperCase()) {
    case "CONFIRMED":
      return "CONFIRMED";
    case "RECEIVED":
    case "RECEIVED_IN_CASH":
      return "RECEIVED";
    case "OVERDUE":
      return "OVERDUE";
    case "REFUNDED":
    case "REFUND_REQUESTED":
      return "REFUNDED";
    case "PENDING":
    case "AWAITING_RISK_ANALYSIS":
      return "PENDING";
    default:
      return "FAILED";
  }
}

const isSettled = (s: PaymentStatus) => s === "RECEIVED" || s === "CONFIRMED";
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The three numbers a charge card shows, computed the same way regardless of the
 * data source (our Payment rows or the live Asaas charge), so the two screens
 * never diverge:
 * - `amount`: the headline — what's owed NOW (principal + accrued multa/juros)
 *   while open, or what was actually PAID once settled.
 * - `principal`: the original charge value.
 * - `surcharge`: the multa/juros portion (0 when none).
 *
 * Key subtlety: once a charge is paid late, Asaas moves the surcharge INTO the
 * paid total, so the paid amount already includes it — we must NOT add it again.
 */
export interface ChargeAmounts {
  /** Manchete: total pago (se liquidada) ou devido hoje (se aberta). */
  amount: number;
  principal: number;
  surcharge: number;
  /**
   * Quanto FALTOU, quando a cobrança foi liquidada por menos que o devido —
   * caso do "recebido em dinheiro" de R$ 500 numa cobrança de R$ 531,25. Sem
   * isto a tela mostra só os 500 e o débito de 31,25 fica invisível.
   */
  shortfall: number;
  /**
   * Do que faltou, quanto um desconto da casa (`rentCredits`) cobriu — já
   * descontado de `shortfall`. Ver `rentChargeDiscounts`.
   */
  discount: number;
  isPaid: boolean;
}

/** ChargeAmounts from one of our Payment rows (the DB / elo fino source). */
export function paymentAmounts(
  p: Payment,
  now: Date = new Date(),
  /** Desconto da casa que cobre o que faltou (`rentChargeDiscounts`). */
  discount = 0,
): ChargeAmounts {
  if (isSettled(p.status)) {
    const paid = p.paidValue ?? p.amount;
    const surcharge = paid > p.amount ? round2(paid - p.amount) : 0;
    // Pagou menos que o principal: a diferença é dívida em aberto — salvo o
    // que um desconto cobriu.
    const missing = paid < p.amount ? round2(p.amount - paid) : 0;
    const covered = round2(Math.min(missing, Math.max(0, discount)));
    return {
      amount: paid,
      principal: p.amount,
      surcharge,
      shortfall: round2(missing - covered),
      discount: covered,
      isPaid: true,
    };
  }
  // The charge's own percents. Unknown (null: imported from the provider
  // without them) = none — the house default is for what WE emit, never
  // invented on read.
  const surcharge = accruedSurcharge(
    p.amount,
    p.dueDate,
    p.finePercent ?? 0,
    p.interestPercent ?? 0,
    now,
  );
  return {
    amount: round2(p.amount + surcharge),
    principal: p.amount,
    surcharge,
    shortfall: 0,
    discount: 0,
    isPaid: false,
  };
}

/** ChargeAmounts from a live Asaas charge (the read-through source). */
export function asaasChargeAmounts(
  c: AsaasChargeRef,
  now: Date = new Date(),
): ChargeAmounts {
  const providerSurcharge =
    c.interestValue && c.interestValue > 0 ? c.interestValue : 0;
  if (isSettled(mapAsaasStatus(c.status))) {
    // Liquidada. Duas formas, e o principal sai diferente em cada uma:
    //  - paga integralmente (talvez em atraso): `value` JÁ é o total pago, com
    //    o acréscimo embutido → principal = value − acréscimo;
    //  - recebida por um valor diferente (em dinheiro/desconto): o Asaas
    //    sobrescreveu `value` com o recebido e `originalValue` guarda o
    //    principal → principal = originalValue, sem subtrair nada.
    const paid = c.value;
    const principal =
      c.originalValue ?? round2(c.value - providerSurcharge);
    const shortfall = Math.max(
      0,
      round2(principal + providerSurcharge - paid),
    );
    return {
      amount: paid,
      principal,
      surcharge: providerSurcharge,
      shortfall,
      discount: 0,
      isPaid: true,
    };
  }
  // Open: `c.value` is the principal; add the accrual (provider's when present,
  // otherwise computed from the charge's own fine/interest config).
  const surcharge =
    providerSurcharge > 0
      ? providerSurcharge
      : accruedSurcharge(c.value, c.dueDate, c.finePercent, c.interestPercent, now);
  return {
    amount: round2(c.value + surcharge),
    principal: c.value,
    surcharge,
    shortfall: 0,
    discount: 0,
    isPaid: false,
  };
}
