import type { AiDismissal, AiReviewResult } from "./contract-ai-review";

/** The review by AI as recorded on the contract. */
export interface StoredAiReview extends AiReviewResult {
  dismissals: AiDismissal[];
  ranAt: string;
}

export const CONTRACT_STATUSES = ["DRAFT", "SENT", "SIGNED", "VOID", "REVOKED"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

/** Caução clause HTML per CautionType (fills the {{{caucaoClause}}} slot). */
export type CaucaoClauses = Record<string, string>;

/** A reusable contract model, managed from within the platform. */
export interface ContractTemplate {
  id: string;
  name: string;
  slug: string;
  bodyHtml: string;
  caucaoClauses: CaucaoClauses;
  version: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** A generated contract, snapshotting the rendered HTML + variables. */
export interface Contract {
  id: string;
  rentalId: string;
  templateId: string | null;
  templateVersion: number;
  renderedHtml: string;
  variables: Record<string, unknown>;
  documentId: string | null;
  status: ContractStatus;
  provider: string | null;
  externalId: string | null;
  signUrl: string | null;
  signedAt: Date | null;
  /** Replaced by a newer signed contract of the same kind (status REVOKED). */
  revokedAt: Date | null;
  /** Who generated the PDF and who confirmed "revisei os termos" (and when). */
  generatedByUserId: string | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  /** The automatic review's warnings on screen when the person confirmed. */
  reviewWarnings: string[];
  /** The review by AI of the frozen text (null = contract from before it). */
  aiReview: StoredAiReview | null;
  createdAt: Date;
  updatedAt: Date;
}
