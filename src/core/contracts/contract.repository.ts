import type { Contract, ContractKind, ContractStatus, StoredAiReview } from "./contract.entity";

export interface CreateContractData {
  rentalId: string;
  templateId: string | null;
  templateVersion: number;
  renderedHtml: string;
  variables: Record<string, unknown>;
  documentId: string | null;
  kind: ContractKind;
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
  /** Contrato cujo PDF é este documento (o elo que a assinatura percorre). */
  findByDocumentId(documentId: string): Promise<Contract | null>;
  markSigned(id: string, signedAt: Date): Promise<Contract>;
  /**
   * When `contract` is a RENTAL contract: the other SIGNED RENTAL contracts of
   * the same rental become REVOKED by it. An OTHER contract (a standalone
   * term) never revokes anything. Returns how many.
   */
  revokePreviousOfSameKind(contract: Contract, at: Date): Promise<number>;
  /** Records the review by AI (and its justifications) on a generated contract. */
  setAiReview(id: string, review: StoredAiReview): Promise<Contract>;
  delete(id: string): Promise<void>;
}
