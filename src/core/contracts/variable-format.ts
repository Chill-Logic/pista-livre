/**
 * Formatting for document (contract/proposal) variables. Values reach Handlebars
 * as ready-to-print strings — the renderer registers no helpers on purpose.
 *
 * This was duplicated verbatim in ContractService and ProposalService; it lives
 * here so both sides (and the auto-derived variables) format the same way.
 */

const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
// Calendar dates (startDate, due dates, CNH validity) are stored at midnight
// UTC and carry no time-of-day → format in UTC so the day never shifts.
const dShort = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
// Timestamps do have a time-of-day → Brasília wall clock.
const dStamp = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});
// dLong renders only "now" (signature place/date) → Brasília wall clock.
const dLong = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});

export function money(v: number | null | undefined): string {
  return v == null ? "" : brl.format(v);
}

export function short(d: Date | string | null | undefined): string {
  if (!d) return "";
  return dShort.format(new Date(d));
}

export function stamp(d: Date | string | null | undefined): string {
  if (!d) return "";
  return dStamp.format(new Date(d));
}

export function longDate(d: Date = new Date()): string {
  return dLong.format(d);
}

/**
 * Weekday names in the register a contract uses (lowercase, mid-sentence:
 * "toda segunda-feira"). Deliberately NOT `WEEKDAY_LABELS` from the UI layer,
 * which is title-case for table cells.
 */
export const WEEKDAYS = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
];

export function weekday(day: number | null | undefined): string {
  return day == null ? "" : (WEEKDAYS[day] ?? "");
}

/**
 * Enum wording for CURATED contract variables — lowercase/phrase form, because
 * these land mid-sentence ("pagamento via boleto", "cobrado ao final de cada
 * ciclo"). Contracts already emitted carry this exact wording, so it must not
 * drift towards the title-case UI labels.
 */
export const CONTRACT_PAYMENT_METHODS: Record<string, string> = {
  PIX: "PIX",
  BOLETO: "boleto",
  CREDIT_CARD: "cartão de crédito",
};

export const CONTRACT_RENT_BILLING_TIMINGS: Record<string, string> = {
  CYCLE_START: "no início de cada ciclo (pré-pago)",
  CYCLE_END: "ao final de cada ciclo (pós-pago)",
};

export const CONTRACT_RATE_PERIODS: Record<string, string> = {
  DAILY: "diária",
  WEEKLY: "semanal",
  MONTHLY: "mensal",
  YEARLY: "anual",
};

/**
 * Portuguese labels for the enums reachable through the AUTO (schema-derived)
 * variables, keyed by the Prisma enum name. Title-case here: these render as
 * standalone field values, not mid-sentence.
 *
 * Lives in the domain rather than importing `@/lib/labels` because core never
 * depends on the app layer.
 */
const ENUM_LABELS: Record<string, Record<string, string>> = {
  VehicleStatus: {
    AVAILABLE: "Disponível",
    IN_CONTRACTING: "Em contratação",
    RESERVED: "Reservado",
    RENTED: "Alugado",
    MAINTENANCE: "Manutenção",
    INACTIVE: "Inativo",
  },
  RatePeriod: {
    DAILY: "Diária",
    WEEKLY: "Semanal",
    MONTHLY: "Mensal",
    YEARLY: "Anual",
  },
  PaymentMethod: {
    PIX: "PIX",
    BOLETO: "Boleto",
    CREDIT_CARD: "Cartão de crédito",
  },
  RentBillingTiming: {
    CYCLE_START: "Início do ciclo (pré-pago)",
    CYCLE_END: "Fim do ciclo (pós-pago)",
  },
  CautionType: {
    FIXED: "Fixo (depósito único)",
    WEEKLY: "Parcelada semanal",
    INSTALLMENTS: "Parcelada (entrada + saldos)",
  },
  RentalStatus: {
    DRAFT: "Rascunho",
    RESERVED: "Reservada",
    CONTRACT_PENDING: "Aguardando assinatura",
    SIGNED: "Assinado",
    AWAITING_CAUTION: "Aguardando caução",
    AWAITING_DELIVERY: "Aguardando entrega",
    ACTIVE: "Ativa",
    RETURNED: "Encerrada",
    CANCELLED: "Cancelada",
    WITHDRAWN: "Desistência",
  },
  RentalSource: { SYSTEM: "Sistema", MANUAL: "Retroativa" },
  LeadStatus: {
    NEW: "Novo",
    CONTACTED: "Contatado",
    QUALIFYING: "Qualificando",
    DOCUMENTS: "Documentos",
    CONTRACT: "Contrato",
    WON: "Efetivado",
    LOST: "Perdido",
  },
};

export function enumLabel(enumName: string | undefined, value: string): string {
  if (!enumName) return value;
  return ENUM_LABELS[enumName]?.[value] ?? value;
}
