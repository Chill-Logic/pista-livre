import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import type { DocumentService } from "../documents/document.service";
import type { DocumentOwnerType } from "../documents/document.entity";
import type {
  SignatureProvider,
  SignatureSigner,
  SignatureWebhookEvent,
} from "../ports/signature-provider.port";
import {
  isEditableSignatureStatus,
  signatureBlockers,
  type SignatureRequest,
  type SignatureRequestStatus,
  type SignerChannel,
  type SignerInput,
} from "./signature-request.entity";
import type {
  ListSignatureRequestsFilter,
  SignatureRequestRepository,
  UpdateSignatureRequestData,
} from "./signature-request.repository";

/** Canal do domínio → o que o port espera. */
const CHANNEL_TO_PORT: Record<SignerChannel, SignatureSigner["notify"]> = {
  EMAIL: "email",
  WHATSAPP: "whatsapp",
  SMS: "sms",
  NONE: "none",
};

const ROLE_TO_PORT = {
  SIGN: "sign",
  PARTY: "party",
  CONTRACTOR: "contractor",
} as const;

/**
 * Pedidos de assinatura. O ponto do desenho: TUDO é configurado localmente
 * enquanto o pedido é rascunho — o provedor só é tocado em `send`. Rascunho
 * errado não vira envelope desperdiçado lá fora.
 */
export class SignatureRequestService {
  constructor(
    private readonly repo: SignatureRequestRepository,
    private readonly documents: DocumentService,
    private readonly provider: SignatureProvider,
  ) {}

  get(id: string): Promise<SignatureRequest | null> {
    return this.repo.findById(id);
  }

  async getOrFail(id: string): Promise<SignatureRequest> {
    const request = await this.repo.findById(id);
    if (!request) throw new NotFoundError("SignatureRequest", id);
    return request;
  }

  list(filter: ListSignatureRequestsFilter = {}): Promise<SignatureRequest[]> {
    return this.repo.list(filter);
  }

  listByOwner(
    ownerType: DocumentOwnerType,
    ownerId: string,
  ): Promise<SignatureRequest[]> {
    return this.repo.listByOwner(ownerType, ownerId);
  }

  findLiveByDocumentId(documentId: string): Promise<SignatureRequest | null> {
    return this.repo.findLiveByDocumentId(documentId);
  }

  byDocumentIds(documentIds: string[]): Promise<SignatureRequest[]> {
    return this.repo.findByDocumentIds(documentIds);
  }

  /**
   * Torna um PDF assinável. Só PDF: o provedor até aceita outros formatos, mas
   * o que vale juridicamente é o que o cliente vê — e o que a gente congela e
   * anexa é sempre PDF.
   */
  async createForDocument(input: {
    documentId: string;
    name?: string;
    createdByUserId?: string | null;
  }): Promise<SignatureRequest> {
    const doc = await this.documents.findById(input.documentId);
    if (!doc) throw new NotFoundError("Document", input.documentId);

    const isPdf =
      doc.contentType === "application/pdf" ||
      doc.filename.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      throw new ValidationError(
        "Só documentos em PDF podem ser enviados para assinatura",
      );
    }

    const live = await this.repo.findLiveByDocumentId(input.documentId);
    if (live) {
      throw new ConflictError(
        "Este documento já tem um pedido de assinatura em andamento",
      );
    }

    return this.repo.create({
      documentId: input.documentId,
      name: (input.name ?? "").trim() || stripExtension(doc.filename),
      createdByUserId: input.createdByUserId ?? null,
    });
  }

  async update(
    id: string,
    data: UpdateSignatureRequestData,
  ): Promise<SignatureRequest> {
    await this.assertDraft(id);
    if (data.name !== undefined && !data.name.trim()) {
      throw new ValidationError("Informe um nome para o documento");
    }
    if (data.remindInterval !== undefined && data.remindInterval < 1) {
      throw new ValidationError("O lembrete precisa ser de ao menos 1 dia");
    }
    return this.repo.update(id, data);
  }

  /** A tela manda a lista inteira (ordem incluída) — mais simples que diffar. */
  async setSigners(
    id: string,
    signers: SignerInput[],
  ): Promise<SignatureRequest> {
    await this.assertDraft(id);
    const normalised = signers.map((signer, index) => ({
      ...signer,
      name: signer.name.trim(),
      email: signer.email.trim().toLowerCase(),
      // A ordem que vale é a da lista; o número digitado é só apoio visual.
      order: signer.order > 0 ? signer.order : index + 1,
    }));
    return this.repo.replaceSigners(id, normalised);
  }

  /** O que falta para poder enviar (alimenta o botão e o modal). */
  async blockers(id: string): Promise<string[]> {
    return signatureBlockers(await this.getOrFail(id));
  }

  /**
   * Cria o envelope no provedor e ativa. É o ÚNICO ponto que fala com o
   * provedor no fluxo de emissão — e só roda depois de o emissor confirmar.
   */
  async send(id: string): Promise<SignatureRequest> {
    const request = await this.getOrFail(id);
    if (request.status !== "DRAFT") {
      throw new ConflictError(
        "Este pedido já foi enviado. Cancele antes de enviar de novo.",
      );
    }

    const blockers = signatureBlockers(request);
    if (blockers.length) throw new ValidationError(blockers.join("; "));

    const doc = await this.documents.findById(request.documentId);
    if (!doc) throw new NotFoundError("Document", request.documentId);
    const pdf = await this.documents.readFile(doc.storageKey);
    if (!pdf) throw new NotFoundError("Arquivo do documento", doc.storageKey);

    // Ordem de assinatura: o provedor agrupa por número, então normalizamos
    // para 1..n contíguo (se o operador deixou 1,1,5 vira 1,1,2).
    const ordered = [...request.signers].sort((a, b) => a.order - b.order);
    const groups = [...new Set(ordered.map((s) => s.order))];

    const sent = await this.provider.send({
      documentName: request.name,
      pdf,
      message: request.message ?? undefined,
      metadata: { signatureRequestId: request.id },
      signers: ordered.map((signer) => ({
        name: signer.name,
        email: signer.email,
        documentation: signer.documentation,
        phone: signer.phone,
        order: groups.indexOf(signer.order) + 1,
        role: ROLE_TO_PORT[signer.role],
        notify: CHANNEL_TO_PORT[signer.notify],
      })),
    });

    return this.repo.markSent(id, {
      provider: "clicksign",
      externalId: sent.externalId,
      signerExternalIds: ordered.map(() => null),
    });
  }

  async cancel(id: string): Promise<SignatureRequest> {
    const request = await this.getOrFail(id);
    if (request.status === "SIGNED") {
      throw new ConflictError("Um documento já assinado não pode ser cancelado");
    }
    return this.repo.setStatus(id, "CANCELED");
  }

  async remove(id: string): Promise<void> {
    const request = await this.getOrFail(id);
    if (request.status === "SENT") {
      throw new ConflictError(
        "Cancele o pedido antes de excluir — ele está em assinatura no provedor.",
      );
    }
    await this.repo.delete(id);
  }

  /** Reenvia o convite a um signatário (e-mail, gratuito no provedor). */
  async notifySigner(id: string, signerId: string): Promise<void> {
    const request = await this.getOrFail(id);
    if (request.status !== "SENT" || !request.externalId) {
      throw new ConflictError("Este pedido não está em assinatura");
    }
    const signer = request.signers.find((s) => s.id === signerId);
    if (!signer) throw new NotFoundError("Signatário", signerId);
    if (!signer.externalId) {
      throw new ValidationError(
        "Este signatário ainda não foi sincronizado com o provedor",
      );
    }
    await this.provider.notifySigner(request.externalId, signer.externalId);
  }

  /**
   * Aplica um evento do provedor. Resolve por `metadata.signatureRequestId` (o
   * elo que nós mesmos plantamos no upload) e cai no `externalId` para
   * envelopes vinculados retroativamente, que não têm esse metadata.
   */
  async applyWebhook(event: SignatureWebhookEvent): Promise<void> {
    const fromMetadata =
      typeof event.metadata?.signatureRequestId === "string"
        ? await this.repo.findById(event.metadata.signatureRequestId)
        : null;
    const request =
      fromMetadata ??
      (await this.repo.findByExternalId(event.externalDocumentId));
    if (!request) return;

    const next: SignatureRequestStatus | null =
      event.outcome === "signed"
        ? "SIGNED"
        : event.outcome === "refused"
          ? "REFUSED"
          : event.outcome === "canceled"
            ? "CANCELED"
            : null;
    if (!next || request.status === next) return;

    await this.repo.setStatus(
      request.id,
      next,
      next === "SIGNED" ? new Date() : null,
    );
  }

  private async assertDraft(id: string): Promise<SignatureRequest> {
    const request = await this.getOrFail(id);
    if (!isEditableSignatureStatus(request.status)) {
      throw new ConflictError(
        "Este pedido já foi enviado e não pode mais ser editado",
      );
    }
    return request;
  }
}

function stripExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(0, dot) : filename;
}
