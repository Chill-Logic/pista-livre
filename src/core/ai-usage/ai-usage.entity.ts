/** What the AI call was for (`AiUsage.sessionType`). */
export type AiSessionType =
  | "contract_personalize"
  | "proposal_personalize"
  | "contract_chat"
  | "partner_contract_chat"
  | "proposal_chat"
  | "connection_test"
  | "vehicle_document_read"
  /** The assistant outside an editor (any screen), with attachments. */
  | "assistant_chat"
  /** A customer document (CNH, RG, comprovante) read to prefill the form. */
  | "customer_document_read"
  /** WhatsApp group: is this message (no trigger) still for the bot? */
  | "whatsapp_continuation"
  /** The review by AI before a contract is generated or sent (incoherences + legal). */
  | "contract_review"
  /** The Estagiário answering a customer on WhatsApp. */
  | "support_chat";

/**
 * Where the cost came from (`AiUsage.originType` + `originId`). A draft that
 * isn't saved yet (stand-alone proposal) or a connection test has no id — the
 * origin exists only as a type.
 */
export type AiUsageOrigin =
  | { type: "RENTAL"; id: string }
  | { type: "LEAD"; id: string }
  | { type: "CONTRACT_DRAFT"; id: null }
  | { type: "PROPOSAL_DRAFT"; id: null }
  | { type: "PARTNER_CONTRACT"; id: string }
  | { type: "INTEGRATION_TEST"; id: null }
  /** A CRLV read to prefill the vehicle form (nothing saved yet). */
  | { type: "VEHICLE_DOCUMENT"; id: null }
  /** The assistant on any screen (no record behind the conversation). */
  | { type: "ASSISTANT"; id: null }
  /** A customer document read to prefill the form (nothing saved yet). */
  | { type: "CUSTOMER_DOCUMENT"; id: null }
  /** The Estagiário answering a customer on WhatsApp (the ticket of that conversation). */
  | { type: "SUPPORT_TICKET"; id: string };

/** Who triggered the call and from where — what the record is attributed to. */
export interface AiCallTrace {
  userId: string;
  origin: AiUsageOrigin;
}

/**
 * Tokens of one call, already normalized by the provider's client: cache
 * reads/writes apart from the regular input (OpenAI and Gemini count cached
 * tokens INSIDE the prompt; their clients take them out).
 */
export interface AiTokenUsage {
  /** The model that actually answered (a fallback may differ from the asked). */
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  requestId: string | null;
}

export interface AiUsageRecord extends AiTokenUsage {
  originType: AiUsageOrigin["type"];
  originId: string | null;
  userId: string;
  sessionType: AiSessionType;
  provider: string;
  costUsd: number;
}

/** Is there anything worth recording? (a call that never reached the provider has none) */
export function hasTokens(u: AiTokenUsage): boolean {
  return (
    u.inputTokens > 0 ||
    u.outputTokens > 0 ||
    u.cacheReadTokens > 0 ||
    u.cacheCreationTokens > 0
  );
}

/** A count from a provider payload: positive finite number, else 0. */
export function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/** A recorded call, as the usage screen lists it. */
export interface AiUsageEntry extends AiUsageRecord {
  id: string;
  createdAt: Date;
  /** Name of the staff member (null when the user no longer exists). */
  userName: string | null;
}

export interface AiUsageTotals {
  calls: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

/** One slice of a period (by task, by model, by person). */
export interface AiUsageSlice {
  key: string;
  /** Model slices: the provider. Person slices: the name. */
  label: string | null;
  calls: number;
  costUsd: number;
}

/** [start, end) of a period, as instants. */
export interface AiUsageRange {
  start: Date;
  end: Date;
}
