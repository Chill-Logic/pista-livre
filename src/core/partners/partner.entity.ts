import type { RatePeriod } from "../vehicles/vehicle.entity";

export const PARTNER_DOCUMENT_TYPES = ["CPF", "CNPJ"] as const;
export type PartnerDocumentType = (typeof PARTNER_DOCUMENT_TYPES)[number];

/** INVESTMENT = veículos no nome da empresa; MANAGEMENT = veículo no nome do parceiro. */
export const PARTNER_CONTRACT_TYPES = ["INVESTMENT", "MANAGEMENT"] as const;
export type PartnerContractType = (typeof PARTNER_CONTRACT_TYPES)[number];

/** The investor's contribution: the motorcycles themselves, or money. */
export const PARTNER_CONTRIBUTION_TYPES = ["ASSETS", "CASH"] as const;
export type PartnerContributionType = (typeof PARTNER_CONTRIBUTION_TYPES)[number];

/** What the partner's share is taken from. */
export const PARTNER_SHARE_BASES = ["REVENUE", "PROFIT"] as const;
export type PartnerShareBase = (typeof PARTNER_SHARE_BASES)[number];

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
  /** What the company offers the vehicle's rental for, and how often it's charged. */
  offerRate: number | null;
  offerRatePeriod: RatePeriod | null;
  /** Calendar days (YYYY-MM-DD). */
  joinedAt: string;
  leftAt: string | null;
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
  /** The contract's PDF (the last one generated), if any. */
  documentId: string | null;
  documentGeneratedAt: Date | null;
  /** The proposal version the partner accepted (signature and activation go from it). */
  acceptedVersionId: string | null;
  vehicles: PartnerContractVehicle[];
  createdAt: Date;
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
  createdAt: Date;
}
