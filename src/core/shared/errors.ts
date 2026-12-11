/**
 * Domain errors. The presentation layer maps these to HTTP status codes; the
 * domain itself stays transport-agnostic.
 */
export abstract class DomainError extends Error {
  abstract readonly code: string;
  abstract readonly httpStatus: number;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/**
 * What can be "not found" — a code, never a sentence. The Portuguese message
 * comes from the labels (`NOT_FOUND_LABELS` in lib/labels.ts, keyed by these),
 * so the API, the Livrinho and the SPA say the same thing.
 */
export const NOT_FOUND_ENTITIES = [
  "AdditionalDriver",
  "AiAuditLog",
  "CampaignLink",
  "CatalogItem",
  "Category",
  "Company",
  "Contract",
  "ContractDocument",
  "ContractDraft",
  "ContractTemplate",
  "Customer",
  "CustomerDebt",
  "CustomerDebtPayment",
  "Debt",
  "DebtPayment",
  "Document",
  "DocumentFile",
  "Envelope",
  "Expense",
  "Gap",
  "Inspection",
  "InspectionRequirement",
  "LandingVersion",
  "Lead",
  "Maintenance",
  "MaintenanceRequest",
  "Note",
  "OAuthClient",
  "OAuthGrant",
  "Partner",
  "PartnerContract",
  "PartnerContractVehicle",
  "PartnerContractVersion",
  "PartnerPayoutMonth",
  "PartnerPayoutPayment",
  "PartnerContractExpense",
  "PartnerSavingsEntry",
  "Payment",
  "PaymentCard",
  "PaymentLink",
  "PaymentMethod",
  "Pix",
  "Plan",
  "Proposal",
  "ProposalTemplate",
  "Reimbursement",
  "Rental",
  "SignatureRequest",
  "Signer",
  "StatementExport",
  "StatementExportFile",
  "Supplier",
  "SupportTicket",
  "Transfer",
  "User",
  "Vehicle",
  "VehicleType",
] as const;
export type NotFoundEntity = (typeof NOT_FOUND_ENTITIES)[number];

export class NotFoundError extends DomainError {
  readonly code = "NOT_FOUND";
  readonly httpStatus = 404;
  /** What wasn't found (a code: "Vehicle", "Rental"…) — the transport words it. */
  readonly entity: NotFoundEntity;
  /** What to do next, said to the AI ("Tente buscar_clientes."). */
  readonly hint?: string;

  constructor(entity: NotFoundEntity, id?: string, hint?: string) {
    super(id ? `${entity} "${id}" was not found` : `${entity} was not found`);
    this.entity = entity;
    this.hint = hint;
  }
}

export class ValidationError extends DomainError {
  readonly code = "VALIDATION_ERROR";
  readonly httpStatus = 422;
  readonly details?: unknown;

  constructor(message: string, details?: unknown) {
    super(message);
    this.details = details;
  }
}

/** The request itself is malformed (e.g. a body that is not JSON): 400, not a field error. */
export class BadRequestError extends DomainError {
  readonly code = "BAD_REQUEST";
  readonly httpStatus = 400;
}

export class ConflictError extends DomainError {
  readonly code = "CONFLICT";
  readonly httpStatus = 409;
  /** Optional `{ field: message }` — which input collided (e.g. `chassis`). */
  readonly details?: Record<string, string>;

  constructor(message: string, details?: Record<string, string>) {
    super(message);
    this.details = details;
  }
}

export class UnauthorizedError extends DomainError {
  readonly code = "UNAUTHORIZED";
  readonly httpStatus = 401;
}

/** Logged in, but not allowed (e.g. an agent editing another user). 401 would log the SPA out. */
export class ForbiddenError extends DomainError {
  readonly code = "FORBIDDEN";
  readonly httpStatus = 403;
}

/**
 * The payment/signature provider refused or couldn't be reached. Nothing of
 * ours was written when this is thrown by a gateway call, so retrying is safe.
 */
export class ProviderError extends DomainError {
  readonly code = "PROVIDER_ERROR";
  readonly httpStatus = 502;
}

/**
 * The provider call may or may not have taken effect (timeout, connection cut,
 * 5xx): a write may exist on the provider side. Never retry blindly — find
 * out first (e.g. a charge by its externalReference).
 */
export class ProviderUncertainError extends DomainError {
  readonly code = "PROVIDER_UNCERTAIN";
  readonly httpStatus = 502;
}

/** By code (class identity doesn't cross Next's module graphs). */
/** Duck-typed (never instanceof: bundles differ) — any error carrying the code. */
function codeOf(error: unknown): unknown {
  return typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
}

export function isProviderUncertain(error: unknown): boolean {
  return codeOf(error) === "PROVIDER_UNCERTAIN";
}

/** A definite refusal or failure of the provider (nothing written there). */
export function isProviderRefusal(error: unknown): boolean {
  return codeOf(error) === "PROVIDER_ERROR";
}

/**
 * The provider ACCEPTED (e.g. the charge exists in Asaas) but our own record
 * failed. The "Sincronizar do Asaas" backfill brings it in by externalReference.
 */
export class NotRecordedError extends DomainError {
  readonly code = "NOT_RECORDED";
  readonly httpStatus = 500;
}

/** Code a ConflictError carries when a series rent charge already exists for the day. */
export const DUPLICATE_RENT_CHARGE = "DUPLICATE_RENT_CHARGE";

/** The rental already has a series rent charge for that day (unique index). */
export function duplicateRentChargeError(day: string): ConflictError {
  const [y, m, d] = day.split("-");
  return new ConflictError(
    `Já existe cobrança de aluguel para ${d}/${m}/${y}. Se esta é de outro dia, informe em "Referente a".`,
    { reason: DUPLICATE_RENT_CHARGE, day },
  );
}

export function isDuplicateRentCharge(error: unknown): boolean {
  return (
    isDomainError(error) &&
    error.code === "CONFLICT" &&
    (error as { details?: Record<string, string> }).details?.reason === DUPLICATE_RENT_CHARGE
  );
}

/**
 * "Não encontrado?" — pelo CÓDIGO, não por `instanceof` (ver acima: a identidade
 * de classe não atravessa os grafos de módulo do Next). É o que uma página usa
 * para virar 404 em vez de 500.
 */
export function isNotFoundError(error: unknown): error is NotFoundError {
  return isDomainError(error) && error.code === "NOT_FOUND";
}

export function isDomainError(error: unknown): error is DomainError {
  if (error instanceof DomainError) return true;
  // Fallback: duck-type on the discriminating fields. Next compiles server code
  // into multiple bundle graphs, so a thrown error's class identity can differ
  // from the one imported here and `instanceof` alone is unreliable.
  if (!(error instanceof Error)) return false;
  const candidate = error as unknown as Record<string, unknown>;
  return (
    typeof candidate.httpStatus === "number" &&
    typeof candidate.code === "string"
  );
}
