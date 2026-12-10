import {
  ConflictError,
  NotFoundError,
  NotRecordedError,
  ProviderError,
  ValidationError,
  isDomainError,
} from "../shared/errors";
import type { DocumentService } from "../documents/document.service";
import type { ContractSigningService } from "../contracts/contract-signing.service";
import type { EventBus } from "../ports/event-bus.port";
import type { DocumentOwnerType } from "../documents/document.entity";
import type {
  SendForSignatureInput,
  SendForSignatureResult,
  SignatureProvider,
  SignatureReadPort,
  SignatureSigner,
  SignatureWebhookEvent,
} from "../ports/signature-provider.port";
import {
  authChannelFor,
  defaultDeadline,
  isValidRemindInterval,
  REMIND_INTERVALS,
  SENDING_LOCK_MS,
  isEditableSignatureStatus,
  signatureBlockers,
  type SignatureRequest,
  type SignatureRequestSource,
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

/** Canal de autenticação → o que o port espera (nunca "none"). */
const AUTH_TO_PORT = {
  EMAIL: "email",
  WHATSAPP: "whatsapp",
  SMS: "sms",
} as const;

const ROLE_TO_PORT = {
  LESSEE: "lessee",
  LESSOR: "lessor",
  WITNESS: "witness",
  GUARANTOR: "guarantor",
  JOINT_DEBTOR: "joint_debtor",
  CONTRACTOR: "contractor",
  PARTY: "party",
  INTERVENING: "intervening",
  SIGN: "sign",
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
    private readonly reader: SignatureReadPort,
    private readonly events: EventBus,
    /** O que acontece quando o assinado é um CONTRATO (fecha o funil). */
    private readonly contractSigning: ContractSigningService,
    /**
     * What the contract review blocks in a generated contract (empty = may go).
     * Documents that are not contracts return []. Optional for tests.
     */
    private readonly contractBlockers?: (documentId: string) => Promise<string[]>,
  ) {}

  /**
   * Avisa as telas vivas. Toda mudança de estado passa por aqui — sem isso o
   * webhook atualiza o banco e o operador só vê dando F5.
   */
  private announce(request: SignatureRequest): void {
    this.events.publish({
      type: "signature.updated",
      payload: {
        requestId: request.id,
        documentId: request.documentId,
        status: request.status,
      },
    });
  }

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
    /** Other PDFs that go in the same envelope. */
    attachedDocumentIds?: string[];
    name?: string;
    createdByUserId?: string | null;
    source?: SignatureRequestSource;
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

    for (const attachedId of input.attachedDocumentIds ?? []) {
      const attached = await this.documents.findById(attachedId);
      if (!attached) throw new NotFoundError("Document", attachedId);
    }

    return this.repo.create({
      documentId: input.documentId,
      attachedDocumentIds: input.attachedDocumentIds ?? [],
      name: (input.name ?? "").trim() || stripExtension(doc.filename),
      createdByUserId: input.createdByUserId ?? null,
      source: input.source ?? "SYSTEM",
      // Já nasce com um mês de prazo: deixar em branco faria cair no padrão do
      // provedor sem ninguém decidir. A tela edita.
      deadlineAt: defaultDeadline(),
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
    if (
      data.remindInterval !== undefined &&
      !isValidRemindInterval(data.remindInterval)
    ) {
      throw new ValidationError(
        `O provedor só aceita lembrete de ${REMIND_INTERVALS.join(", ")} dias`,
      );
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

  /** "Revisei os termos" before creating the request (who and when). */
  markReviewed(id: string, userId: string): Promise<void> {
    return this.repo.setReviewed(id, userId, new Date());
  }

  /** Who sent it to the provider (kept beside `sentAt`). */
  recordSender(id: string, userId: string): Promise<void> {
    return this.repo.setSentBy(id, userId);
  }

  /**
   * Cria o envelope no provedor e ativa. É o ÚNICO ponto que fala com o
   * provedor no fluxo de emissão — e só roda depois de o emissor confirmar.
   *
   * Sends the request to the provider. Order matters:
   * 1. a CONDITIONAL DRAFT → SENDING in the database — of two clicks only one
   *    gets past it (the other gets a 409), so there is never a double send;
   * 2. checks and files, now against the claimed (frozen) request;
   * 3. the provider call, which persists the envelope id as soon as it exists
   *    and, if this request already has one from an attempt that died
   *    half-way, checks/reuses it instead of creating another;
   * 4. any failure puts the request back to DRAFT with a clear message (the
   *    envelope id stays, so the next click resumes it).
   */
  async send(id: string): Promise<SignatureRequest> {
    const current = await this.getOrFail(id);
    if (current.status !== "DRAFT" && current.status !== "SENDING") {
      throw new ConflictError(
        "Este pedido já foi enviado. Cancele antes de enviar de novo.",
      );
    }

    const request = await this.repo.claimForSending(
      id,
      new Date(Date.now() - SENDING_LOCK_MS),
    );
    if (!request) {
      throw new ConflictError(
        "Este pedido já está sendo enviado para assinatura. Aguarde alguns instantes e atualize a tela.",
      );
    }
    this.announce(request);

    let payload: SendForSignatureInput;
    try {
      payload = await this.buildSendPayload(request);
    } catch (error) {
      // Nothing went to the provider: back to DRAFT, original error untouched.
      await this.releaseToDraft(id);
      throw error;
    }

    let sent: SendForSignatureResult;
    try {
      sent = await this.provider.send({
        ...payload,
        ...(request.externalId ? { existingEnvelopeId: request.externalId } : {}),
        onEnvelopeCreated: (envelopeId) =>
          this.repo.setEnvelope(id, "clicksign", envelopeId),
      });
    } catch (error) {
      await this.releaseToDraft(id);
      throw sendFailure(error);
    }

    try {
      const sentRequest = await this.repo.markSent(id, {
        provider: "clicksign",
        externalId: sent.externalId,
        externalDocumentId: sent.documentExternalId,
        // Mesma ordem em que foram enviados — é o que liga o evento `sign` à
        // nossa linha de signatário.
        signerExternalIds: sent.signerExternalIds.map((externalId) => externalId ?? null),
      });
      this.announce(sentRequest);
      return sentRequest;
    } catch (error) {
      // The envelope is live at the provider but our record failed. Back to
      // DRAFT keeping the envelope id: the next "Enviar" recovers the SAME
      // envelope (no second one, no duplicate signers).
      await this.releaseToDraft(id).catch(() => undefined);
      throw new NotRecordedError(
        `O envelope foi criado no Clicksign, mas não conseguimos registrar o envio aqui. Clique em "Enviar" de novo: o mesmo envelope é reaproveitado. (${errorMessage(error)})`,
      );
    }
  }

  private async releaseToDraft(id: string): Promise<void> {
    const back = await this.repo.releaseToDraft(id);
    this.announce(back);
  }

  /** Everything the provider needs, read from the claimed request. */
  private async buildSendPayload(
    request: SignatureRequest,
  ): Promise<SendForSignatureInput> {
    const blockers = signatureBlockers(request);
    if (blockers.length) throw new ValidationError(blockers.join("; "));

    // A contract the review finds a problem in never goes out (LOC-ELEDGQ6M).
    for (const documentId of [request.documentId, ...request.attachedDocumentIds]) {
      const problems = (await this.contractBlockers?.(documentId)) ?? [];
      if (problems.length) {
        throw new ValidationError(
          `Corrija o contrato antes de enviar (gere um novo): ${problems.join(" ")}`,
        );
      }
    }

    const doc = await this.documents.findById(request.documentId);
    if (!doc) throw new NotFoundError("Document", request.documentId);
    const pdf = await this.documents.readFile(doc.storageKey);
    if (!pdf) throw new NotFoundError("Arquivo do documento", doc.storageKey);
    const attachments: { name: string; pdf: Buffer }[] = [];
    for (const attachedId of request.attachedDocumentIds) {
      const attached = await this.documents.findById(attachedId);
      if (!attached) throw new NotFoundError("Document", attachedId);
      const file = await this.documents.readFile(attached.storageKey);
      if (!file) throw new NotFoundError("Arquivo do documento", attached.storageKey);
      attachments.push({ name: stripExtension(attached.filename), pdf: file });
    }

    // Ordem de assinatura: o provedor agrupa por número, então normalizamos
    // para 1..n contíguo (se o operador deixou 1,1,5 vira 1,1,2). O
    // repositório devolve os signatários já nessa ordem (order, createdAt) —
    // é a ordem que `markSent` usa para casar os ids do provedor.
    const ordered = [...request.signers].sort((a, b) => a.order - b.order);
    const groups = [...new Set(ordered.map((s) => s.order))];

    return {
      documentName: request.name,
      pdf,
      ...(attachments.length ? { attachments } : {}),
      message: request.message ?? undefined,
      deadlineAt: request.deadlineAt ?? undefined,
      remindInterval: request.remindInterval,
      autoClose: request.autoClose,
      metadata: { signatureRequestId: request.id },
      signers: ordered.map((signer) => ({
        name: signer.name,
        email: signer.email,
        documentation: signer.documentation,
        phone: signer.phone,
        order: groups.indexOf(signer.order) + 1,
        role: ROLE_TO_PORT[signer.role],
        notify: CHANNEL_TO_PORT[signer.notify],
        // "NONE" não é autenticação válida (o envelope não ativaria); a tela
        // já não oferece, e aqui o e-mail é a rede de segurança.
        auth: AUTH_TO_PORT[authChannelFor(signer.notify)],
      })),
    };
  }

  /** Envelopes do provedor que ainda não estão vinculados a nenhum pedido. */
  async listUnlinkedEnvelopes(input: {
    status?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{
    items: { externalId: string; name: string; status: string; createdAt: Date | null }[];
    hasMore: boolean;
  }> {
    const { items, hasMore } = await this.reader.listEnvelopes(input);
    const linked = await Promise.all(
      items.map((e) => this.repo.findByExternalId(e.externalId)),
    );
    return {
      items: items.filter((_, index) => !linked[index]),
      hasMore,
    };
  }

  /** Documentos de um envelope do provedor, para o vínculo documento a documento. */
  listEnvelopeDocuments(
    externalId: string,
  ): Promise<{ id: string; filename: string; status: string }[]> {
    return this.reader.listDocuments(externalId);
  }

  /**
   * Vincula um envelope que JÁ existe no provedor a um PDF nosso — para
   * contratos assinados fora do sistema. O status vem do provedor (relido por
   * `getEnvelope`), nunca da tela, e os signatários são importados com a chave
   * deles, então os eventos seguintes já casam.
   */
  /**
   * Vincula um envelope que JÁ existe no provedor a PDFs nossos — contratos
   * assinados fora do sistema.
   *
   * O mapeamento é DOCUMENTO A DOCUMENTO, não envelope a PDF: um envelope pode
   * conter N documentos, e cada um vira um pedido aqui (o nosso modelo é "um
   * pedido = um PDF assinável"). Vincular o envelope inteiro a um único PDF
   * deixava os demais invisíveis.
   *
   * Status e signatários vêm do provedor — a tela só escolhe os pares.
   */
  async importFromProvider(input: {
    externalId: string;
    /** Par (documento no provedor → PDF nosso). Documento não mapeado é ignorado. */
    documents: { externalDocumentId: string; documentId: string }[];
  }): Promise<SignatureRequest[]> {
    if (!input.documents.length) {
      throw new ValidationError("Escolha ao menos um documento para vincular");
    }

    const envelope = await this.reader.getEnvelope(input.externalId);
    if (!envelope) throw new NotFoundError("Envelope", input.externalId);

    // Signatários são do ENVELOPE, então valem para todos os documentos dele.
    const remoteSigners = await this.reader.listSigners(input.externalId);
    const remoteDocs = await this.reader.listDocuments(input.externalId);

    const created: SignatureRequest[] = [];
    for (const pair of input.documents) {
      const already = await this.repo.findByExternalDocumentId(
        pair.externalDocumentId,
      );
      if (already) {
        throw new ConflictError(
          `O documento "${already.name}" já está vinculado a um pedido aqui`,
        );
      }

      const remote = remoteDocs.find((d) => d.id === pair.externalDocumentId);
      const request = await this.createForDocument({
        documentId: pair.documentId,
        source: "IMPORTED",
        // Nome do documento no provedor; com N documentos, o nome do envelope
        // seria o mesmo para todos.
        name: stripExtension(remote?.filename ?? envelope.name),
      });

      if (remoteSigners.length) {
        await this.repo.replaceSigners(
          request.id,
          remoteSigners.map((signer, index) => ({
            name: signer.name,
            email: signer.email ?? "",
            order: index + 1,
            role: "LESSEE" as const,
            notify: "NONE" as const, // já foi convidado lá; não reenviar nada
            externalId: signer.id,
          })),
        );
      }

      await this.repo.markSent(request.id, {
        provider: "clicksign",
        externalId: input.externalId,
        externalDocumentId: pair.externalDocumentId,
        signerExternalIds: remoteSigners.map((s) => s.id),
      });

      // O status do DOCUMENTO espelha o do envelope no provedor.
      const remoteStatus = remote?.status ?? envelope.status;
      if (remoteStatus === "closed") {
        const signedAt = new Date();
        await this.repo.setStatus(request.id, "SIGNED", signedAt);
        const current = await this.getOrFail(request.id);
        await Promise.all(
          current.signers.map((sig) =>
            this.repo.setSignerStatus(sig.id, "SIGNED", signedAt),
          ),
        );
        await this.onSignedRequest(request, signedAt);
      } else if (remoteStatus === "canceled") {
        await this.repo.setStatus(request.id, "CANCELED");
      }

      const finished = await this.getOrFail(request.id);
      this.announce(finished);
      created.push(finished);
    }

    return created;
  }

  async cancel(id: string): Promise<SignatureRequest> {
    const request = await this.getOrFail(id);
    assertNotSending(request);
    if (request.status === "SIGNED") {
      throw new ConflictError("Um documento já assinado não pode ser cancelado");
    }

    if (request.status === "SENT" && request.externalId) {
      const { removed } = await this.provider.cancelEnvelope(request.externalId);
      if (!removed) {
        // Não cancelamos aqui de propósito: marcar CANCELADO local com o
        // envelope vivo lá faria o operador achar que resolveu enquanto o
        // cliente continua sendo cobrado de assinatura. Cancelando no painel, o
        // webhook `cancel` fecha este pedido sozinho.
        throw new ConflictError(
          "O Clicksign não cancela envelope em andamento pela API. Cancele no painel do Clicksign — assim que fizer isso, este pedido é encerrado aqui automaticamente pelo webhook.",
        );
      }
    }
    const canceled = await this.repo.setStatus(id, "CANCELED");
    this.announce(canceled);
    return canceled;
  }

  /**
   * Solta o elo com o provedor e apaga o pedido AQUI — o envelope continua
   * exatamente como está lá.
   *
   * Existe porque um envelope em andamento não pode ser cancelado por API: sem
   * isto, um vínculo retroativo errado fica preso para sempre (não dá para
   * excluir, porque está SENT, nem para cancelar, porque o provedor recusa).
   * É a única saída de um pedido nessa situação — e é a operação certa para um
   * vínculo equivocado, onde o problema é o elo, não o envelope.
   */
  async unlink(id: string): Promise<SignatureRequest> {
    const request = await this.getOrFail(id);
    await this.repo.delete(id);
    this.announce(request);
    return request;
  }

  async remove(id: string): Promise<void> {
    const request = await this.getOrFail(id);
    assertNotSending(request);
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
    // O evento carrega a chave do DOCUMENTO. Casar contra `externalId` (que é
    // do ENVELOPE) nunca dava match — envelopes importados, que não têm o
    // metadata, ficavam SENT para sempre mesmo depois de assinados.
    const request =
      fromMetadata ??
      (await this.repo.findByExternalDocumentId(event.externalDocumentId));
    if (!request) return;

    // Quem o evento identifica (assinou/recusou), quando identifica alguém.
    const signer = event.signerExternalId
      ? request.signers.find((s) => s.externalId === event.signerExternalId)
      : undefined;

    // `sign` é UM signatário concluindo, não o documento fechando: marca a
    // linha dele e o pedido segue em SENT até o evento de fechamento.
    if (event.eventType === "sign") {
      if (signer && signer.status !== "SIGNED") {
        await this.repo.setSignerStatus(signer.id, "SIGNED", new Date());
        // O pedido segue SENT, mas a tela mostra quem já assinou.
        this.announce(await this.getOrFail(request.id));
      }
      return;
    }

    if (event.outcome === "refused" && signer && signer.status !== "REFUSED") {
      await this.repo.setSignerStatus(signer.id, "REFUSED", null);
    }

    // `expired` (prazo atingido) finaliza se ALGUÉM já assinou e cancela se
    // ninguém assinou — é a regra do provedor, e só o nosso dado de signatário
    // resolve qual dos dois aconteceu.
    const anyoneSigned = request.signers.some((s) => s.status === "SIGNED");

    const next: SignatureRequestStatus | null =
      event.outcome === "signed"
        ? "SIGNED"
        : event.outcome === "refused"
          ? "REFUSED"
          : event.outcome === "canceled"
            ? "CANCELED"
            : event.outcome === "expired"
              ? anyoneSigned
                ? "SIGNED"
                : "CANCELED"
              : null;
    if (!next || request.status === next) return;

    // O fechamento normal pode chegar sem os `sign` individuais (evento
    // perdido, ou envelope vinculado retroativamente): se fechou assinado,
    // ninguém ficou pendente. NÃO vale para `expired`, onde o documento fecha
    // justamente COM signatários que não assinaram — marcá-los mentiria.
    if (next === "SIGNED" && event.outcome === "signed") {
      await Promise.all(
        request.signers
          .filter((s) => s.status === "PENDING")
          .map((s) => this.repo.setSignerStatus(s.id, "SIGNED", new Date())),
      );
    }

    const updated = await this.repo.setStatus(
      request.id,
      next,
      next === "SIGNED" ? new Date() : null,
    );
    this.announce(updated);

    if (next === "SIGNED") {
      await this.onSignedRequest(request, updated.signedAt ?? new Date());
    }
  }

  /**
   * Confirmação MANUAL de assinatura — o contrato assinado no papel/WhatsApp,
   * que é o caso do dia a dia enquanto o envio pelo provedor não é o padrão.
   * Passa exatamente pelo mesmo caminho do webhook: mesmo efeito no contrato,
   * na locação, no cliente e no lead.
   */
  async confirmSignedManually(
    id: string,
    userId?: string | null,
  ): Promise<SignatureRequest> {
    const request = await this.getOrFail(id);
    assertNotSending(request);
    if (request.status === "SIGNED") {
      throw new ConflictError("Este pedido já está marcado como assinado");
    }
    if (request.status === "CANCELED" || request.status === "REFUSED") {
      throw new ConflictError(
        "Este pedido foi cancelado ou recusado — crie um novo para registrar a assinatura",
      );
    }

    const signedAt = new Date();
    const updated = await this.repo.setStatus(request.id, "SIGNED", signedAt);
    await Promise.all(
      request.signers
        .filter((sig) => sig.status !== "SIGNED")
        .map((sig) => this.repo.setSignerStatus(sig.id, "SIGNED", signedAt)),
    );
    this.announce(updated);
    await this.onSignedRequest(request, signedAt, userId);
    return this.getOrFail(request.id);
  }

  /**
   * Um documento passou a valer como assinado. Único lugar que amarra as duas
   * consequências — o anexo passa a constar assinado, e SE ele for um contrato,
   * o negócio fecha (locação → SIGNED, cadastro → cliente, lead → ganho).
   *
   * O anexo é marcado pelo NOSSO id: a chave do provedor nunca foi gravada no
   * Document (o elo vive aqui), então o caminho por `provider`+`externalId` não
   * casaria nada.
   */
  /** The request closed: its document AND the ones that went in the same envelope are signed. */
  private async onSignedRequest(
    request: Pick<SignatureRequest, "documentId" | "attachedDocumentIds">,
    signedAt: Date,
    userId?: string | null,
  ): Promise<void> {
    await this.onSigned(request.documentId, signedAt, userId);
    for (const attachedId of request.attachedDocumentIds ?? []) {
      await this.documents.markSignedById(attachedId, signedAt);
    }
  }

  private async onSigned(
    documentId: string,
    signedAt: Date,
    userId?: string | null,
  ): Promise<void> {
    await this.documents.markSignedById(documentId, signedAt);
    await this.contractSigning.onDocumentSigned(documentId, signedAt, userId);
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

/**
 * While a send is in flight the request is neither ours to change nor live at
 * the provider yet: cancel/delete/confirm would race the provider call.
 */
function assertNotSending(request: SignatureRequest): void {
  if (request.status === "SENDING") {
    throw new ConflictError(
      "O envio para assinatura está em andamento. Aguarde alguns instantes e atualize a tela.",
    );
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The provider failed: same error kind (status code) as before, with the
 * message saying what happened to the request.
 */
function sendFailure(error: unknown): Error {
  const prefix =
    "O envio para assinatura falhou e o pedido voltou para rascunho. Corrija e envie de novo.";
  if (isDomainError(error)) {
    error.message = `${prefix} ${error.message}`;
    return error;
  }
  return new ProviderError(`${prefix} ${errorMessage(error)}`);
}

function stripExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(0, dot) : filename;
}
