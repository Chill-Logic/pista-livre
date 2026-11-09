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
  payoutDay: number | null;
  startDate: string;
  endDate: string | null;
  notes: string | null;
  /** The contract's PDF (the last one generated), if any. */
  documentId: string | null;
  documentGeneratedAt: Date | null;
  vehicles: PartnerContractVehicle[];
  createdAt: Date;
}
