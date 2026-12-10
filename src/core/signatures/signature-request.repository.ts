import type { DocumentOwnerType } from "../documents/document.entity";
import type {
  SignatureRequest,
  SignatureRequestSource,
  SignatureRequestStatus,
  SignatureSignerStatus,
  SignerInput,
} from "./signature-request.entity";

export interface CreateSignatureRequestData {
  documentId: string;
  attachedDocumentIds?: string[];
  name: string;
  createdByUserId: string | null;
  deadlineAt: Date | null;
  source?: SignatureRequestSource;
}

export interface UpdateSignatureRequestData {
  name?: string;
  message?: string | null;
  deadlineAt?: Date | null;
  remindInterval?: number;
  autoClose?: boolean;
}

export interface ListSignatureRequestsFilter {
  status?: SignatureRequestStatus[];
}

export interface SignatureRequestRepository {
  create(data: CreateSignatureRequestData): Promise<SignatureRequest>;
  findById(id: string): Promise<SignatureRequest | null>;
  findByExternalId(externalId: string): Promise<SignatureRequest | null>;
  /** Pelo id do DOCUMENTO no provedor — é assim que o webhook nos encontra. */
  findByExternalDocumentId(
    externalDocumentId: string,
  ): Promise<SignatureRequest | null>;
  /** O pedido VIVO (rascunho ou enviado) daquele documento, se houver. */
  findLiveByDocumentId(documentId: string): Promise<SignatureRequest | null>;
  findByDocumentIds(documentIds: string[]): Promise<SignatureRequest[]>;
  list(filter: ListSignatureRequestsFilter): Promise<SignatureRequest[]>;
  /** Pedidos cujos documentos pertencem àquele dono (locação, cliente…). */
  listByOwner(
    ownerType: DocumentOwnerType,
    ownerId: string,
  ): Promise<SignatureRequest[]>;
  update(
    id: string,
    data: UpdateSignatureRequestData,
  ): Promise<SignatureRequest>;
  /** Troca a lista inteira de signatários (só faz sentido em rascunho). */
  replaceSigners(id: string, signers: SignerInput[]): Promise<SignatureRequest>;
  /** Records who confirmed the review summary before creating the request. */
  setReviewed(id: string, userId: string, at: Date): Promise<void>;
  /** Records who sent the request to the provider. */
  setSentBy(id: string, userId: string): Promise<void>;
  /**
   * Conditional DRAFT → SENDING (or takes over a SENDING lock older than
   * `staleBefore`). Atomic in the database: of two concurrent clicks only one
   * gets the request back; the other gets null.
   */
  claimForSending(id: string, staleBefore: Date): Promise<SignatureRequest | null>;
  /** SENDING → DRAFT after a failed send (keeps `externalId` for the retry). */
  releaseToDraft(id: string): Promise<SignatureRequest>;
  /** Persists the provider envelope as soon as it exists (status untouched). */
  setEnvelope(id: string, provider: string, externalId: string): Promise<void>;
  markSent(
    id: string,
    data: {
      provider: string;
      externalId: string;
      externalDocumentId: string | null;
      /** ids do provedor, na mesma ordem em que os signatários foram criados. */
      signerExternalIds: (string | null)[];
    },
  ): Promise<SignatureRequest>;
  setStatus(
    id: string,
    status: SignatureRequestStatus,
    signedAt?: Date | null,
  ): Promise<SignatureRequest>;
  setSignerStatus(
    signerId: string,
    status: SignatureSignerStatus,
    signedAt: Date | null,
  ): Promise<void>;
  delete(id: string): Promise<void>;
}
