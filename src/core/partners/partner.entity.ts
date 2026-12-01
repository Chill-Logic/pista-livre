import type { RatePeriod } from "../vehicles/vehicle.entity";

export const PARTNER_DOCUMENT_TYPES = ["CPF", "CNPJ"] as const;
export type PartnerDocumentType = (typeof PARTNER_DOCUMENT_TYPES)[number];

/** INVESTMENT = veículos no nome da empresa; MANAGEMENT = veículo no nome do parceiro ou da empresa. */
export const PARTNER_CONTRACT_TYPES = ["INVESTMENT", "MANAGEMENT"] as const;
export type PartnerContractType = (typeof PARTNER_CONTRACT_TYPES)[number];

/** The investor's contribution: the motorcycles themselves, or money. */
export const PARTNER_CONTRIBUTION_TYPES = ["ASSETS", "CASH"] as const;
export type PartnerContributionType = (typeof PARTNER_CONTRIBUTION_TYPES)[number];

/** What the partner's share is taken from. */
export const PARTNER_SHARE_BASES = ["REVENUE", "PROFIT"] as const;
export type PartnerShareBase = (typeof PARTNER_SHARE_BASES)[number];

/**
 * How a MANAGEMENT contract pays the owner. SHARE = the company keeps its fee
 * (% and/or fixed) and the owner gets the rest; FIXED = the owner gets a fixed
 * amount per vehicle per month, proportional to the days it was rented, minus
 * the maintenance fee (% of that amount) and the costs that are the owner's —
 * what the renter pays above it stays with the company (the "repasse fixo" of
 * the Italo contract, 2026-11-13).
 */
export const PARTNER_PAYOUT_MODES = ["SHARE", "FIXED"] as const;
export type PartnerPayoutMode = (typeof PARTNER_PAYOUT_MODES)[number];

/**
 * FIXED payout: how the real maintenance cost of the month (what the company
 * paid at the shop for that vehicle) reaches the owner. COST_SHARE = the owner
 * bears X% of it (the company the rest); COST_PLUS_FEE = the whole cost plus
 * X% on top. Karina asked to simulate both (2026-11-13).
 */
export const PARTNER_MAINTENANCE_MODES = ["COST_SHARE", "COST_PLUS_FEE"] as const;
export type PartnerMaintenanceMode = (typeof PARTNER_MAINTENANCE_MODES)[number];

/** How often the partner's payout happens (always made outside the system). */
export const PARTNER_PAYOUT_FREQUENCIES = ["WEEKLY", "BIWEEKLY", "MONTHLY"] as const;
export type PartnerPayoutFrequency = (typeof PARTNER_PAYOUT_FREQUENCIES)[number];

/** Who bears a vehicle cost. The renter only for maintenance caused by misuse and fines. */
export const PARTNER_COST_PAYERS = ["COMPANY", "PARTNER", "RENTER"] as const;
export type PartnerCostPayer = (typeof PARTNER_COST_PAYERS)[number];

/** The vehicle costs a contract assigns. */
export const PARTNER_COSTS = ["maintenance", "insurance", "tracker", "taxes", "fines"] as const;
export type PartnerCost = (typeof PARTNER_COSTS)[number];
/** Costs the renter can bear (the others are the company's or the partner's). */
export const RENTER_PAYABLE_COSTS: readonly PartnerCost[] = ["maintenance", "fines"];

export const PARTNER_CONTRACT_STATUSES = ["DRAFT", "ACTIVE", "ENDED"] as const;
export type PartnerContractStatus = (typeof PARTNER_CONTRACT_STATUSES)[number];

/**
 * Someone whose motorcycles the company manages: a person or a company
 * (`documentType`). Registered by the staff only; reads app.parceiro.
 */
export interface Partner {
  id: string;
  name: string;
  tradeName: string | null;
  documentType: PartnerDocumentType;
  /** Digits only (CPF: 11; CNPJ: 14, may be alphanumeric). */
  document: string;
  email: string;
  phone: string | null;
  pixKey: string | null;
  notes: string | null;
  active: boolean;
  hasAccess: boolean;
  lastLoginAt: Date | null;
  lastSeenAt: Date | null;
  createdAt: Date;
}

/** A motorcycle in a contract and the window in which it is the partner's. */
export interface PartnerContractVehicle {
  id: string;
  contractId: string;
  vehicleId: string;
  /** Contribution in assets: what the partner paid for it. */
  acquisitionValue: number | null;
  /**
   * What the company offers the vehicle's rental for, per recurrence (one or
   * both; adjustable whatever the recurrence). `offerRate`/`offerRatePeriod`
   * mirror the monthly one, else the weekly (what reads a single value).
   */
  offerWeekly: number | null;
  offerMonthly: number | null;
  offerRate: number | null;
  offerRatePeriod: RatePeriod | null;
  /** Calendar days (YYYY-MM-DD). */
  joinedAt: string;
  leftAt: string | null;
}

/**
 * The calculator's scenario of a contract ("Quanto o parceiro recebe?"): how
 * many vehicles, at what rent, how much rented and what each costs. A working
 * note the screen and the assistant share — not a term (never in a proposal).
 */
export interface PartnerCalculatorScenario {
  count: number | null;
  rate: number | null;
  period: "DAILY" | "WEEKLY" | "MONTHLY" | null;
  occupancy: number | null;
  /** Per vehicle per month (taxes: per YEAR, as the screen asks). */
  costs: Partial<Record<PartnerCost, number | null>>;
}

export interface PartnerContract {
  id: string;
  code: string;
  partnerId: string;
  type: PartnerContractType;
  status: PartnerContractStatus;
  contributionType: PartnerContributionType | null;
  contributionAmount: number | null;
  contributionDate: string | null;
  shareBase: PartnerShareBase | null;
  sharePercent: number | null;
  adminFeePercent: number | null;
  adminFeeFixed: number | null;
  /** Management: share of the revenue (default) or a fixed payout per vehicle. */
  payoutMode: PartnerPayoutMode;
  /** FIXED: what the owner gets per vehicle per month (pro rata of the days rented). */
  fixedPayout: number | null;
  /** FIXED: the X% of the maintenance rule (see maintenanceMode). */
  maintenanceFeePercent: number | null;
  /** FIXED: how the month's real maintenance cost comes off the payout. */
  maintenanceMode: PartnerMaintenanceMode | null;
  payoutFrequency: PartnerPayoutFrequency;
  /** Monthly: day of the month. */
  payoutDay: number | null;
  /** Weekly/biweekly: 0 = Sunday … 6 = Saturday. */
  payoutWeekday: number | null;
  /** Who pays each vehicle cost. */
  costs: Record<PartnerCost, PartnerCostPayer>;
  startDate: string;
  endDate: string | null;
  notes: string | null;
  calculatorScenario: PartnerCalculatorScenario | null;
  /** The contract's PDF (the last one generated), if any. */
  documentId: string | null;
  documentGeneratedAt: Date | null;
  /** The proposal version the partner accepted (signature and activation go from it). */
  acceptedVersionId: string | null;
  vehicles: PartnerContractVehicle[];
  createdAt: Date;
}

/**
 * The contract's other documents, besides the contract itself (22/11/2026, the
 * Italo deal). CONTRIBUTION_TERM = the term recognising that the partner paid
 * for the vehicles registered in the company's name, and the company's duty to
 * transfer the vehicles themselves (not the money) when the partnership ends.
 */
export const PARTNER_INSTRUMENT_KINDS = ["CONTRIBUTION_TERM", "CUSTOM"] as const;
export type PartnerInstrumentKind = (typeof PARTNER_INSTRUMENT_KINDS)[number];

/** Default titles; CUSTOM ("Outro termo") is named by the staff. */
export const PARTNER_INSTRUMENT_TITLES: Record<PartnerInstrumentKind, string> = {
  CONTRIBUTION_TERM: "Termo de reconhecimento de aporte e transferência dos bens",
  CUSTOM: "Termo",
};

/** Kinds that exist at most once per contract (CUSTOM can repeat). */
export const SINGLE_INSTRUMENT_KINDS: readonly PartnerInstrumentKind[] = ["CONTRIBUTION_TERM"];

/**
 * Which contracts can carry each document. The contribution term goes with an
 * investment AND, since 01/12/2026, with a management contract (the Italo
 * deal: his vehicles, registered in the company's name, administered by it
 * and transferred to him at the end — the owner chose "Administração" over
 * "Investimento" for what it really is).
 */
export function instrumentAllowed(kind: PartnerInstrumentKind, c: Pick<PartnerContract, "type">): boolean {
  if (kind === "CONTRIBUTION_TERM") return c.type === "INVESTMENT" || c.type === "MANAGEMENT";
  return kind === "CUSTOM";
}

/** The document's name: the one it was given (CUSTOM), else the kind's. */
export function instrumentTitle(i: Pick<PartnerContractInstrument, "kind" | "title">): string {
  return i.title?.trim() || PARTNER_INSTRUMENT_TITLES[i.kind];
}

/** One of the contract's other documents: its text lives in a ContractDraft, its PDF in documentId. */
export interface PartnerContractInstrument {
  id: string;
  contractId: string;
  kind: PartnerInstrumentKind;
  /** The name (CUSTOM); null = the kind's title. */
  title: string | null;
  documentId: string | null;
  documentGeneratedAt: Date | null;
  createdAt: Date;
}

/** A document frozen with a proposal version, besides the contract. */
export interface PartnerVersionAttachment {
  kind: PartnerInstrumentKind;
  title: string;
  bodyHtml: string;
  documentId: string;
}

export const PARTNER_PROPOSAL_STATUSES = ["PROPOSED", "ACCEPTED", "REJECTED", "WITHDRAWN", "SUPERSEDED"] as const;
export type PartnerProposalStatus = (typeof PARTNER_PROPOSAL_STATUSES)[number];

/** One version of the contract proposal sent to the partner (terms + PDF frozen). */
export interface PartnerContractVersion {
  id: string;
  contractId: string;
  number: number;
  status: PartnerProposalStatus;
  terms: unknown;
  bodyHtml: string;
  documentId: string;
  proposedByUserId: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  decidedIp: string | null;
  decidedUserAgent: string | null;
  signatureRequestId: string | null;
  /** The contract's other documents as proposed (frozen with the version). */
  attachments: PartnerVersionAttachment[];
  createdAt: Date;
}
