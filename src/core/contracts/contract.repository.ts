import type { Contract, ContractStatus, StoredAiReview } from "./contract.entity";

export interface CreateContractData {
  rentalId: string;
  templateId: string | null;
  templateVersion: number;
  renderedHtml: string;
  variables: Record<string, unknown>;
  documentId: string | null;
  status: ContractStatus;
  generatedByUserId?: string | null;
  reviewedByUserId?: string | null;
  reviewedAt?: Date | null;
  reviewWarnings?: string[];
  aiReview?: StoredAiReview | null;
}

export interface ContractRepository {
  create(data: CreateContractData): Promise<Contract>;
  findById(id: string): Promise<Contract | null>;
  findByRentalId(rentalId: string): Promise<Contract[]>;
  findByExternalId(externalId: string): Promise<Contract | null>;
  /** Contrato cujo PDF é este documento (o elo que a assinatura percorre). */
  findByDocumentId(documentId: string): Promise<Contract | null>;
  setSignature(
    id: string,
    data: { provider: string; externalId: string; signUrl: string | null },
  ): Promise<Contract>;
  markSigned(id: string, signedAt: Date): Promise<Contract>;
  /**
   * The other SIGNED contracts of the same rental and the same kind (by the
   * document's type: contract of rental × anything else) become REVOKED by
   * `contract`. Returns how many.
   */
  revokePreviousOfSameKind(contract: Contract, at: Date): Promise<number>;
  /** Records the review by AI (and its justifications) on a generated contract. */
  setAiReview(id: string, review: StoredAiReview): Promise<Contract>;
  delete(id: string): Promise<void>;
}
