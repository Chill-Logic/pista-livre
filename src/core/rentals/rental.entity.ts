import type { RateSegment } from "./rate-segments";
import type { RatePeriod } from "../vehicles/vehicle.entity";
import type { ChargeChannel } from "../payments/payment.entity";

/** Valor da 1ª cobrança: o ciclo inteiro ou só os dias desde o início. */
export type FirstChargeAmount = "FULL" | "PRORATED";

/** A 1ª cobrança da automação à espera do dia de sair (yyyy-mm-dd). */
export interface PendingFirstCharge {
  dueDate: string;
  amount: FirstChargeAmount;
}

/** Page size for the rentals list (infinite scroll). */
/**
 * Who pays what in the vehicle's upkeep (05/12/2026). COMPANY = as always (the
 * company pays; what the customer pays he asks back as a refund).
 * CUSTOMER_OIL = the customer pays the oil changes and corrective work; the
 * company only the km revision and natural wear — the portal has no refund and
 * gains "Trocas de óleo" (his care history counts at the end of the fidelity).
 */
export const MAINTENANCE_RULES = ["COMPANY", "CUSTOMER_OIL"] as const;
export type MaintenanceRule = (typeof MAINTENANCE_RULES)[number];

export const MAINTENANCE_RULE_LABELS: Record<MaintenanceRule, string> = {
  COMPANY: "Empresa arca com a manutenção",
  CUSTOMER_OIL: "Cliente cuida do óleo",
};

/**
 * May the customer ask for a refund on this rental? COMPANY: always (the
 * contract promises it). CUSTOMER_OIL: only with "Pode pedir reembolso" on
 * (28/12/2026) — for what the team authorized, never the oil. The ONE place
 * that answers this (portal, WhatsApp and staff screens).
 */
export function allowsReimbursement(rental: Pick<Rental, "maintenanceRule" | "reimbursementAllowed">): boolean {
  return rental.maintenanceRule !== "CUSTOMER_OIL" || rental.reimbursementAllowed;
}

export const NO_REIMBURSEMENT_MESSAGE =
  "O reembolso não está liberado nesta locação. Se a equipe autorizou a despesa, fale com ela.";

export const RENTALS_PAGE_SIZE = 12;

export const RENTAL_STATUSES = [
  "DRAFT",
  "RESERVED",
  "CONTRACT_PENDING",
  "SIGNED",
  "AWAITING_CAUTION",
  "AWAITING_DELIVERY",
  "ACTIVE",
  "RETURNED",
  "CANCELLED",
  "WITHDRAWN",
] as const;
export type RentalStatus = (typeof RENTAL_STATUSES)[number];

export const CAUTION_TYPES = ["FIXED", "WEEKLY", "INSTALLMENTS"] as const;
export type CautionType = (typeof CAUTION_TYPES)[number];

export const RENTAL_SOURCES = ["SYSTEM", "MANUAL"] as const;
export type RentalSource = (typeof RENTAL_SOURCES)[number];

export const PAYMENT_METHODS = ["PIX", "BOLETO", "CREDIT_CARD"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Rent charge timing in the cycle: start = prepaid, end = postpaid. */
export const RENT_BILLING_TIMINGS = ["CYCLE_START", "CYCLE_END"] as const;
export type RentBillingTiming = (typeof RENT_BILLING_TIMINGS)[number];

export interface RentalCustomerRef {
  id: string;
  name: string;
  document: string;
}

export interface RentalVehicleRef {
  id: string;
  plate: string;
  brand: string;
  model: string;
  year: number;
}

/**
 * Condutor adicional autorizado e devedor solidário (ver `additional-drivers.ts`).
 * É um cliente — pré-cadastro ou cliente de verdade — ligado à locação.
 */
export interface AdditionalDriver {
  id: string;
  customerId: string;
  /** ISO date: a inclusão vale a partir deste dia. */
  startsAt: string;
  /** Taxa única de inclusão (0 = sem taxa). */
  feeAmount: number;
  /**
   * PENDING = espera a próxima cobrança de aluguel; APPLIED = já entrou; NONE =
   * sem taxa; WAIVED = dispensada depois de incluída (ex.: o valor foi embutido
   * no aluguel mensal).
   */
  feeStatus: "PENDING" | "APPLIED" | "NONE" | "WAIVED";
  feePaymentId: string | null;
  feeAppliedAt: string | null;
  feeWaivedAt?: string | null;
  feeWaivedByUserId?: string | null;
  createdByUserId: string | null;
  createdAt: string;
}

/** One line of an installment-based caução (kept for the contract). */
export interface CautionInstallment {
  label: string;
  amount: number;
  dueDate: string;
  description?: string;
}

/** Framework-agnostic rental. Money is a plain number in the domain. */
export interface Rental {
  id: string;
  code: string;
  customer: RentalCustomerRef;
  vehicle: RentalVehicleRef;
  startDate: Date;
  endDate: Date | null;
  rate: number;
  ratePeriod: RatePeriod;
  paymentMethod: PaymentMethod | null;
  /** 0=Sun .. 6=Sat, for weekly billing. */
  paymentWeekday: number | null;
  /** Rent auto-billing opt-in (job only bills ACTIVE + enabled rentals). */
  autoBillingEnabled: boolean;
  /** Caução: the job emits the next parcels by itself (opt-in). */
  cautionAutoBilling: boolean;
  /** Who pays what in the upkeep (see MAINTENANCE_RULES). */
  maintenanceRule: MaintenanceRule;
  /** Only weighs on CUSTOMER_OIL — read it through `allowsReimbursement`. */
  reimbursementAllowed: boolean;
  /** Rent charge timing (prepaid/postpaid). Caução has its own rules. */
  rentBillingTiming: RentBillingTiming;
  /**
   * Por onde a automação emite o aluguel: "asaas" (gateway, com fatura/pix) ou
   * "manual" (só no nosso banco — o cliente paga no nosso pix e o staff dá a
   * baixa). Mesmos valores de `Payment.provider`, de propósito: o canal É o
   * provider da cobrança que ele gera.
   */
  billingChannel: ChargeChannel;
  /**
   * 1ª cobrança da automação deixada para "perto do vencimento": o job a emite
   * na antecedência da periodicidade (`rentLeadDays`) e limpa. Null = nada
   * pendente (a série segue como sempre).
   */
  pendingFirstCharge: PendingFirstCharge | null;
  /**
   * Dias da semana (0=Dom..6=Sáb) em que a DIÁRIA não cobra — "domingo não
   * conta". A automação pula esses dias; nas outras periodicidades é ignorado.
   */
  billingSkipWeekdays: number[];
  /**
   * Dias ESPECÍFICOS abonados na diária (ex.: descontados por uma manutenção
   * que o locatário pagou). Não são cobrados nem contam no saldo da diária.
   */
  billingWaivedDays: WaivedDay[];
  /** Descontos em dinheiro no aluguel (contam como pagamento). */
  rentCredits: RentCredit[];
  /** Condutores adicionais (devedores solidários). Não se removem. */
  additionalDrivers: AdditionalDriver[];
  /**
   * Linha do tempo de valores (ver `rate-segments.ts`): cada dia usa o valor
   * vigente nele. `rate` é o vigente hoje.
   */
  rateSegments: RateSegment[];
  /** Optimistic-concurrency version of the Json lists (see RentalRepository.updateJsonFields). */
  version: number;
  /**
   * De quando a conciliação da diária conta (data de calendário, meia-noite
   * UTC). Null = a partir da 1ª cobrança de aluguel.
   */
  rentReconcileFrom: Date | null;
  /** Vehicle handover (calendar date): rent counts from it. Null = not yet. */
  handoverAt: Date | null;
  cautionType: CautionType | null;
  cautionTotal: number | null;
  /** Weekly caução: installment value + weekday. */
  cautionInstallmentValue: number | null;
  cautionWeekday: number | null;
  /** Installment caução (entrada + saldos). */
  cautionInstallments: CautionInstallment[] | null;
  status: RentalStatus;
  source: RentalSource;
  notes: string | null;
  /** Set when the rental was terminated ("Rescindir"); null otherwise. */
  termination: RentalTermination | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Why a rental ended early or on time — several at once (e.g. NON_PAYMENT +
 * VEHICLE_REPOSSESSED). OTHER requires a text.
 */
export const RENTAL_TERMINATION_REASONS = [
  "END_OF_TERM",
  "CUSTOMER_REQUEST",
  "NON_PAYMENT",
  "VEHICLE_REPOSSESSED",
  "CLAIM",
  "BREACH",
  "OTHER",
] as const;
export type RentalTerminationReason = (typeof RENTAL_TERMINATION_REASONS)[number];

export interface RentalTermination {
  /** Calendar date the rental ended (midnight UTC) — billing runs up to it. */
  date: Date;
  reasons: RentalTerminationReason[];
  otherReason: string | null;
  notes: string | null;
  byUserId: string | null;
  /** When it was recorded. */
  at: Date;
}

/** Dia abonado na diária: data de calendário (yyyy-mm-dd) + o porquê. */
export interface WaivedDay {
  date: string;
  reason: string | null;
  /** O motivo aparece no extrato do cliente (o staff decide; ausente = não). */
  showInReport?: boolean;
  /** Gerado pela regra de dias que não cobram (ex.: domingo) — sempre aparece. */
  auto?: boolean;
}

/**
 * Desconto em DINHEIRO no aluguel — ex.: o locatário pagou uma manutenção de
 * R$ 50 do bolso e a casa abateu da semana. Diferente do abono (que tira um
 * dia inteiro, e só na diária), vale em qualquer periodicidade e conta como
 * pagamento: abate o aluguel em aberto mais antigo.
 */
export interface RentCredit {
  id: string;
  /** yyyy-mm-dd: quando o desconto foi dado. */
  date: string;
  amount: number;
  reason: string | null;
  /** O motivo aparece no extrato do cliente (o staff decide). */
  showInReport: boolean;
  /**
   * Saldo TRANSFERIDO para um débito do cliente (`CustomerDebt.id`): o
   * desconto zera a locação e o débito passa a ser o único lugar do valor.
   * Só sai excluindo o débito.
   */
  debtId?: string | null;
}

/** O motivo do abono vai para o extrato do cliente? */
export function waivedReasonVisible(day: WaivedDay): boolean {
  return Boolean(day.reason) && (day.auto === true || day.showInReport === true);
}

/** Regra da casa: na diária, domingo não conta (0=Dom). Editável por locação. */
export const DEFAULT_DAILY_SKIP_WEEKDAYS: readonly number[] = [0];

/** Legal status transitions. Retroactive (MANUAL) records set status at creation. */
const ALLOWED_TRANSITIONS: Record<RentalStatus, RentalStatus[]> = {
  DRAFT: [
    "RESERVED",
    "CONTRACT_PENDING",
    "SIGNED",
    "AWAITING_CAUTION",
    "AWAITING_DELIVERY",
    "ACTIVE",
    "CANCELLED",
    "WITHDRAWN",
  ],
  RESERVED: [
    "CONTRACT_PENDING",
    "SIGNED",
    "AWAITING_CAUTION",
    "AWAITING_DELIVERY",
    "ACTIVE",
    "CANCELLED",
    "WITHDRAWN",
  ],
  CONTRACT_PENDING: [
    "SIGNED",
    "AWAITING_CAUTION",
    "AWAITING_DELIVERY",
    "ACTIVE",
    "CANCELLED",
    "WITHDRAWN",
  ],
  SIGNED: [
    "AWAITING_CAUTION",
    "AWAITING_DELIVERY",
    "ACTIVE",
    "CANCELLED",
    "WITHDRAWN",
  ],
  AWAITING_CAUTION: ["AWAITING_DELIVERY", "ACTIVE", "CANCELLED", "WITHDRAWN"],
  AWAITING_DELIVERY: ["ACTIVE", "CANCELLED", "WITHDRAWN"],
  ACTIVE: ["RETURNED", "CANCELLED"],
  RETURNED: [],
  CANCELLED: [],
  WITHDRAWN: [],
};

export function canTransition(from: RentalStatus, to: RentalStatus): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Divulgação progressiva no portal do locatário, por status:
 * - básico (Detalhes/Contrato/CRLV): sempre visível.
 * - financeiro (Cobranças/Notas fiscais): a partir de "Aguardando caução".
 * - operacional (Vistorias/Manutenções/Reembolsos/Documentos): a partir de "Ativa".
 * Locações encerradas (RETURNED/CANCELLED) mantêm o histórico completo (só leitura).
 */
const PRE_CAUTION_STATUSES: RentalStatus[] = [
  "DRAFT",
  "RESERVED",
  "CONTRACT_PENDING",
  "SIGNED",
];
export function rentalFinancialVisible(status: RentalStatus): boolean {
  return !PRE_CAUTION_STATUSES.includes(status);
}
export function rentalOperationalVisible(status: RentalStatus): boolean {
  return (
    status === "ACTIVE" ||
    status === "RETURNED" ||
    status === "CANCELLED" ||
    status === "WITHDRAWN"
  );
}

/** Terminal states — the rental is closed and the portal is read-only. */
export function isRentalClosed(status: RentalStatus): boolean {
  return (
    status === "RETURNED" || status === "CANCELLED" || status === "WITHDRAWN"
  );
}

/**
 * Projections' conventions (month = 4 weeks), kept under their old names:
 * the conversions live in core/shared/period-conversions.ts.
 */
export {
  PROJECTION_WEEKS_PER_MONTH as WEEKS_PER_MONTH,
  toProjectionWeeklyRate as toWeeklyRate,
} from "../shared/period-conversions";

/**
 * Where the rent starts counting: the vehicle handover. The customer may sign
 * today and pick the vehicle up days later — those days are not rent. Without
 * a handover (old rentals, drafts) it falls back to the contract start.
 */
export function billingStartOf(rental: Pick<Rental, "handoverAt" | "startDate">): Date {
  return new Date(rental.handoverAt ?? rental.startDate);
}
