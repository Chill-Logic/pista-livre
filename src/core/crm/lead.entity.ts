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
  { code: "OTHER", label: "Outro" },
] as const;

export function lostReasonLabel(code: string): string {
  return LEAD_LOST_REASONS.find((r) => r.code === code)?.label ?? code;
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
