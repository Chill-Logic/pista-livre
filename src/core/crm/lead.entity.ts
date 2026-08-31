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
}

export interface CreateLeadInput {
  name: string;
  phone: string;
  email?: string | null;
  desiredModelId?: string | null;
  desiredVehicle?: string | null;
  campaignLinkId?: string | null;
  isTest?: boolean;
  first: LeadTouch;
  last: LeadTouch;
}
