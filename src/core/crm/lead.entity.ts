export const LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "QUALIFYING",
  "DOCUMENTS",
  "CONTRACT",
  "WON",
  "LOST",
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Estágios ativos/ganho selecionáveis no dropdown. LOST vai por botão próprio
 * (exige motivo); LOST/WON são terminais → retomar cria uma cópia. */
export const SELECTABLE_LEAD_STATUSES = LEAD_STATUSES.filter(
  (s) => s !== "LOST",
);

export function isTerminalLeadStatus(status: LeadStatus): boolean {
  return status === "LOST" || status === "WON";
}

/** Phone as a comparison key: digits only, without the Brazil country code. */
export function phoneKey(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 12 && digits.startsWith("55") ? digits.slice(2) : digits;
}

/** E-mail as a comparison key (trimmed, lower case); empty = no e-mail. */
export function emailKey(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

/** First name as a comparison key: lower case, no accents. */
export function firstNameKey(name: string | null | undefined): string {
  return (name ?? "")
    .trim()
    .split(/\s+/)[0]
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Same contact: same phone (≥ 10 digits) or same e-mail. Alone it only hints
 * at a duplicate; reusing a lead also needs the name (samePerson).
 */
export function sameContact(
  a: { phone: string; email: string | null },
  b: { phone: string; email: string | null },
): boolean {
  const pa = phoneKey(a.phone);
  if (pa.length >= 10 && pa === phoneKey(b.phone)) return true;
  const ea = emailKey(a.email);
  return ea.length > 0 && ea === emailKey(b.email);
}

/**
 * Same contact AND same first name. The public form only reuses a lead on
 * this: the questionnaire prefills the lead's name and e-mail, so matching by
 * phone alone would show someone's data to whoever typed their number.
 */
export function samePerson(
  a: { name: string; phone: string; email: string | null },
  b: { name: string; phone: string; email: string | null },
): boolean {
  const name = firstNameKey(a.name);
  return name.length > 0 && name === firstNameKey(b.name) && sameContact(a, b);
}

/** Motivos de perda MAPEADOS (checkboxes) — código estável p/ relatório. */
export const LEAD_LOST_REASONS = [
  { code: "PRICE", label: "Achou caro" },
  { code: "NO_CNH", label: "Sem CNH / documentação" },
  { code: "NO_PROFILE", label: "Perfil não aprovado" },
  { code: "GHOSTED", label: "Sumiu / não respondeu" },
  { code: "COMPETITOR", label: "Foi na concorrência" },
  { code: "NO_STOCK", label: "Sem veículo disponível" },
  { code: "GAVE_UP", label: "Desistiu" },
  { code: "DUPLICATE", label: "Lead duplicado" },
  { code: "INVALID", label: "Inválido (spam, teste, dados falsos)" },
  { code: "OTHER", label: "Outro" },
] as const;

/**
 * Loss reasons that mean "this was never a real prospect": the lead is
 * DISCARDED and stays out of the funnel counts and the conversion by source
 * (it still shows in the loss reasons report, so the volume of junk is seen).
 */
export const DISCARD_REASONS = ["INVALID", "DUPLICATE"] as const;

export function isDiscardedLead(lead: { status: string; lostReasons: string[] }): boolean {
  return (
    lead.status === "LOST" &&
    lead.lostReasons.some((r) => (DISCARD_REASONS as readonly string[]).includes(r))
  );
}

export function lostReasonLabel(code: string): string {
  return LEAD_LOST_REASONS.find((r) => r.code === code)?.label ?? code;
}

/**
 * Qualificação — o roteiro que o SDR usa antes de apresentar os planos. Os
 * códigos são estáveis (relatório); os rótulos PT ficam aqui porque são a
 * PERGUNTA em si, não tradução de enum do domínio.
 */
export const WORK_APP_OPTIONS = [
  "iFood",
  "99",
  "Uber",
  "Rappi",
  "Loggi",
  "Lalamove",
  "Shopee",
  "Mercado Livre",
] as const;

export const APPS_EXPERIENCE_OPTIONS = [
  { code: "NONE", label: "Ainda não trabalho com aplicativo" },
  { code: "LT_6M", label: "Menos de 6 meses" },
  { code: "M6_12M", label: "De 6 meses a 1 ano" },
  { code: "Y1_3", label: "De 1 a 3 anos" },
  { code: "GT_3Y", label: "Mais de 3 anos" },
] as const;

export function appsExperienceLabel(code: string | null): string | null {
  if (!code) return null;
  return APPS_EXPERIENCE_OPTIONS.find((o) => o.code === code)?.label ?? code;
}

export const INCOME_TYPE_OPTIONS = [
  { code: "PRIMARY", label: "É minha única fonte de renda" },
  { code: "COMPLEMENTARY", label: "É uma renda complementar" },
] as const;

export function incomeTypeLabel(code: string | null): string | null {
  if (!code) return null;
  return INCOME_TYPE_OPTIONS.find((o) => o.code === code)?.label ?? code;
}

/** Respostas de perfil do lead (etapa 1 do questionário). */
export interface LeadQualification {
  workApps: string[];
  appsExperience: string | null;
  incomeType: string | null;
  wantsOwnVehicle: boolean | null;
}

export const LEAD_ACTIVITY_TYPES = [
  "NOTE",
  "FIRST_CONTACT",
  "CALL",
  "CONTACT_ATTEMPT",
  "WHATSAPP",
  "MEETING",
  "STATUS_CHANGE",
] as const;

export type LeadActivityType = (typeof LEAD_ACTIVITY_TYPES)[number];

/** Tipos que o SDR registra manualmente (STATUS_CHANGE é automático). */
export const SDR_ACTIVITY_TYPES = LEAD_ACTIVITY_TYPES.filter(
  (t) => t !== "STATUS_CHANGE",
);

export interface LeadActivity {
  id: string;
  leadId: string;
  type: LeadActivityType;
  note: string | null;
  createdByUserId: string | null;
  createdByName: string | null; // nome do staff que registrou (resolvido)
  createdAt: Date;
}

/** Um toque de atribuição (first ou last). */
export interface LeadTouch {
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmTerm?: string | null;
  utmContent?: string | null;
  referrer?: string | null;
  landing?: string | null;
  touchAt?: Date | null;
}

export interface Lead {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  desiredModelId: string | null;
  desiredVehicle: string | null;
  status: LeadStatus;
  isTest: boolean;
  lostReasons: string[]; // motivos mapeados (checkboxes) — p/ relatório
  lostReason: string | null; // detalhe/observação livre da perda
  reopenedFromId: string | null; // lead de origem, quando esta é uma retomada
  reopenReason: string | null; // motivo da retomada (nesta cópia)
  notes: string | null;
  campaignLinkId: string | null;
  customerId: string | null;
  // Qualificação respondida no questionário público (null = ainda não respondeu).
  workApps: string[];
  appsExperience: string | null;
  incomeType: string | null;
  wantsOwnVehicle: boolean | null;
  interestedPlanId: string | null;
  qualifiedAt: Date | null;
  first: LeadTouch;
  last: LeadTouch;
  createdAt: Date;
  updatedAt: Date;
  // Enriquecidos p/ a lista (evita N+1 na apresentação).
  desiredModelName?: string | null;
  campaignLabel?: string | null;
  reopenedFromName?: string | null;
}

export interface CreateLeadInput {
  name: string;
  phone: string;
  email?: string | null;
  desiredModelId?: string | null;
  desiredVehicle?: string | null;
  campaignLinkId?: string | null;
  isTest?: boolean;
  reopenedFromId?: string | null;
  reopenReason?: string | null;
  first: LeadTouch;
  last: LeadTouch;
}
