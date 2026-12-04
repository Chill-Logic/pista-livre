import type { ContractDraft, ContractDraftRevision, ContractDraftVia } from "./contract-draft.entity";

export interface ContractDraftWrite {
  html: string;
  via: ContractDraftVia;
  userId: string | null;
  history: ContractDraftRevision[];
}

export interface ContractDraftRepository {
  findById(id: string): Promise<ContractDraft | null>;
  findByRentalTemplate(rentalId: string, templateId: string): Promise<ContractDraft | null>;
  /** Creates it; when another request created it first, returns that one. */
  createOrGet(rentalId: string, templateId: string, data: ContractDraftWrite): Promise<ContractDraft>;
  /**
   * Saves only if the draft is still at `expectedVersion` (then version + 1).
   * Null = someone saved in between (or it's gone).
   */
  saveIfVersion(id: string, expectedVersion: number, data: ContractDraftWrite): Promise<ContractDraft | null>;
  deleteByRental(rentalId: string): Promise<void>;
  findByRental(rentalId: string): Promise<ContractDraft[]>;
  findByPartnerContract(partnerContractId: string): Promise<ContractDraft | null>;
  /** Same as createOrGet, owned by a partner contract (one per contract). */
  createOrGetForPartnerContract(partnerContractId: string, data: ContractDraftWrite): Promise<ContractDraft>;
  findByPartnerInstrument(partnerInstrumentId: string): Promise<ContractDraft | null>;
  /** Same, owned by another document of a partner contract (one per document). */
  createOrGetForPartnerInstrument(partnerInstrumentId: string, data: ContractDraftWrite): Promise<ContractDraft>;
}
