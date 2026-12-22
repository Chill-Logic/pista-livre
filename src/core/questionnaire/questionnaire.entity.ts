export const QUESTIONNAIRE_STEPS = [
  "QUALIFICATION",
  "PLANS",
  "REGISTRATION",
  "DONE",
] as const;

export type QuestionnaireStep = (typeof QUESTIONNAIRE_STEPS)[number];

/** Validade do link enviado ao cliente (dias). Curto o bastante pra um link
 *  vazado não virar porta aberta; longo pra ele responder com calma. */
export const QUESTIONNAIRE_TTL_DAYS = 30;

/**
 * O que o cliente DECLAROU no cadastro, congelado na sessão (JSON cifrado no
 * repositório — tem CPF/RG/endereço). Serve de prova do que foi enviado mesmo
 * quando o Customer já existia e não foi sobrescrito.
 */
export interface QuestionnaireDraft {
  name: string;
  email: string;
  phone: string;
  document: string;
  birthDate: string | null;
  nationality: string | null;
  maritalStatus: string | null;
  profession: string | null;
  rg: string | null;
  addressLine: string | null;
  addressNumber: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  submittedAt: string;
}

/**
 * Sessão do questionário NÃO LOGADO. O token é a URL que o SDR manda no
 * WhatsApp: opaca, com validade e retomável — o cliente responde em duas
 * sentadas e cai na etapa onde parou.
 */
export interface QuestionnairePrefill {
  name: string;
  phone: string;
  email: string | null;
}

export interface QuestionnaireSession {
  id: string;
  token: string;
  leadId: string | null;
  campaignLinkId: string | null;
  step: QuestionnaireStep;
  planId: string | null;
  customerId: string | null;
  draft: QuestionnaireDraft | null;
  /**
   * What the person typed when opening it through a PUBLIC form. The page shows
   * THIS, never the lead's stored contact: whoever types someone's first name +
   * phone must not get that person's full name and e-mail back. Null = opened
   * by the team (link sent to the lead), which shows the lead.
   */
  prefill: QuestionnairePrefill | null;
  submittedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The contact a PUBLIC page may show for this session: what the visitor typed
 * (public form), or the lead's own (link the team sent). Never mix the two.
 */
export function publicContact(
  session: QuestionnaireSession,
  lead: { name: string; phone: string; email: string | null } | null,
): QuestionnairePrefill {
  if (session.prefill) return session.prefill;
  return { name: lead?.name ?? "", phone: lead?.phone ?? "", email: lead?.email ?? null };
}

export function isSessionExpired(
  session: QuestionnaireSession,
  now = new Date(),
): boolean {
  return session.expiresAt.getTime() <= now.getTime();
}
