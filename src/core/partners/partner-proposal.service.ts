import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import type { SignatureRequestService } from "../signatures/signature-request.service";
import {
  instrumentAllowed,
  instrumentTitle,
  SINGLE_INSTRUMENT_KINDS,
  type PartnerContract,
  type PartnerContractInstrument,
  type PartnerContractVersion,
  type PartnerInstrumentKind,
  type PartnerVersionAttachment,
} from "./partner.entity";
import type { PartnerRepository } from "./partner.repository";
import type { PartnerContractDocumentService } from "./partner-contract-document.service";
import { sameTerms, termsSnapshot } from "./partner-terms";

/** The current text of another document of the contract (its living draft, or the base text). */
export type InstrumentText = (instrumentId: string) => Promise<string>;

/** Where a decision came from (the acceptance is proof: when, IP, browser). */
export interface DecisionMeta {
  ip: string | null;
  userAgent: string | null;
}

/**
 * The contract as a VERSIONED PROPOSAL: the staff sends version N (terms,
 * vehicles and PDF frozen); the partner accepts or refuses it in app.parceiro;
 * the accepted version is what goes to signature (Clicksign) and lets the
 * contract be activated. Changing a term withdraws the pending version.
 */
export class PartnerProposalService {
  constructor(
    private readonly repo: PartnerRepository,
    private readonly documents: PartnerContractDocumentService,
    private readonly signatures: SignatureRequestService,
    private readonly instrumentText?: InstrumentText,
  ) {}

  /**
   * Adds another document to the contract (e.g. the contribution term): it
   * gets its own text and PDF, goes in the proposal and in the same signature
   * envelope. Only while the contract can be worked on; a pending proposal is
   * withdrawn (what the partner would accept changed).
   */
  async addInstrument(contractId: string, kind: PartnerInstrumentKind, title?: string | null): Promise<PartnerContractInstrument> {
    const contract = await this.contract(contractId);
    if (!instrumentAllowed(kind, contract)) {
      throw new ValidationError("Este documento não vale para este tipo de contrato.");
    }
    const name = title?.trim().replace(/\s+/g, " ").slice(0, 120) || null;
    if (kind === "CUSTOM" && !name) {
      throw new ValidationError("Dê um nome ao termo", { title: "Dê um nome ao termo" });
    }
    await this.assertWorkable(contractId);
    const existing = await this.repo.listInstruments(contractId);
    if (SINGLE_INSTRUMENT_KINDS.includes(kind)) {
      // Once per contract: adding it again returns the one there.
      const same = existing.find((i) => i.kind === kind);
      if (same) return same;
    }
    if (name && existing.some((i) => instrumentTitle(i).toLowerCase() === name.toLowerCase())) {
      throw new ValidationError("Já existe um termo com esse nome neste contrato", { title: "Já existe um termo com esse nome" });
    }
    return this.repo.addInstrument(contractId, kind, kind === "CUSTOM" ? name : null);
  }

  async removeInstrument(contractId: string, instrumentId: string): Promise<void> {
    const instrument = await this.repo.findInstrument(instrumentId);
    if (!instrument || instrument.contractId !== contractId) throw new NotFoundError("Documento do contrato", instrumentId);
    await this.assertWorkable(contractId);
    await this.repo.removeInstrument(instrumentId);
  }

  /** The other documents as they go with a version: each text frozen as a PDF. */
  private async attachments(contract: PartnerContract): Promise<PartnerVersionAttachment[]> {
    const instruments = await this.repo.listInstruments(contract.id);
    const out: PartnerVersionAttachment[] = [];
    for (const instrument of instruments) {
      if (!instrumentAllowed(instrument.kind, contract)) {
        throw new ValidationError(
          `${instrumentTitle(instrument)}: este documento não vale para este tipo de contrato. Remova-o antes de propor.`,
        );
      }
      if (!this.instrumentText) throw new ValidationError("Documentos do contrato indisponíveis.");
      const bodyHtml = (await this.instrumentText(instrument.id)).trim();
      const generated = await this.documents.generateInstrument(instrument.id, bodyHtml);
      out.push({
        kind: instrument.kind,
        title: instrumentTitle(instrument),
        bodyHtml,
        documentId: generated.documentId as string,
      });
    }
    return out;
  }

  list(contractId: string): Promise<PartnerContractVersion[]> {
    return this.repo.listVersions(contractId);
  }

  /** Freezes the current terms + the edited text (PDF) as the next version, for the partner to decide. */
  async propose(contractId: string, bodyHtml: string, userId: string): Promise<PartnerContractVersion> {
    const contract = await this.contract(contractId);
    if (contract.status !== "DRAFT") {
      throw new ValidationError("Só um contrato em rascunho vira proposta: o ativo já foi aceito.");
    }
    if (contract.vehicles.some((v) => v.offerRate == null)) {
      throw new ValidationError("Informe a locação oferecida de cada veículo antes de propor.");
    }
    const withPdf = await this.documents.generate(contractId, bodyHtml);
    const attachments = await this.attachments(withPdf);
    await this.repo.withdrawPending(contractId);
    return this.repo.createVersion({
      contractId,
      terms: termsSnapshot(withPdf),
      bodyHtml: bodyHtml.trim(),
      documentId: withPdf.documentId as string,
      proposedByUserId: userId,
      attachments,
    });
  }

  /**
   * "Enviar para assinatura" without the partner's review in app.parceiro
   * (the deal was closed outside, e.g. on WhatsApp): the version is frozen
   * the same way, recorded as ACCEPTED by the company (with that note), and
   * the signature request is opened from it. The partner still signs.
   */
  async sendToSignature(
    contractId: string,
    bodyHtml: string,
    userId: string,
  ): Promise<{ version: PartnerContractVersion; signatureRequestId: string }> {
    const proposed = await this.propose(contractId, bodyHtml, userId);
    const ok = await this.repo.decideVersion(proposed.id, "PROPOSED", {
      status: "ACCEPTED",
      decisionNote: "Aceita pela locadora: combinado fechado por fora, enviado direto para assinatura.",
    });
    if (!ok) throw new ConflictError("Esta versão já foi decidida.");
    await this.repo.supersedeAccepted(contractId, proposed.id);
    await this.repo.setAcceptedVersion(contractId, proposed.id);
    const signatureRequestId = await this.requestSignature(contractId, proposed.id, userId);
    return { version: (await this.repo.findVersion(proposed.id)) as PartnerContractVersion, signatureRequestId };
  }

  /**
   * Can the contract's text and terms still be worked on (by the screen or
   * the assistant)? Only a draft with nothing out: no proposal waiting for
   * the partner and no version already sent to signature.
   */
  async assertWorkable(contractId: string): Promise<void> {
    const contract = await this.contract(contractId);
    if (contract.status !== "DRAFT") {
      throw new ConflictError("Contrato ativo ou encerrado: o texto e os termos não mudam mais.");
    }
    const versions = await this.repo.listVersions(contractId);
    if (versions.some((v) => v.status === "PROPOSED")) {
      throw new ConflictError("Há uma proposta aguardando o parceiro: retire-a para continuar ajustando.");
    }
    if (versions.some((v) => v.status === "ACCEPTED" && v.signatureRequestId && v.id === contract.acceptedVersionId)) {
      throw new ConflictError("Este contrato já foi enviado para assinatura: o texto não muda mais.");
    }
  }

  /**
   * "Enviar para assinatura" on a version already SENT to the partner (the
   * deal closed outside app.parceiro): the same frozen version, recorded as
   * ACCEPTED by the company, goes to signature with all its documents in one
   * envelope. Terms changed since it was sent = send a new version instead.
   */
  async acceptByCompanyAndSign(contractId: string, versionId: string, userId: string): Promise<string> {
    const version = await this.version(contractId, versionId);
    if (version.status !== "PROPOSED") {
      throw new ValidationError("Só a versão aguardando o parceiro pode ser enviada direto para assinatura.");
    }
    const contract = await this.contract(contractId);
    if (!sameTerms(termsSnapshot(contract), version.terms)) {
      throw new ValidationError("Os termos mudaram desde o envio desta versão: envie uma nova versão.");
    }
    const ok = await this.repo.decideVersion(version.id, "PROPOSED", {
      status: "ACCEPTED",
      decisionNote: "Aceita pela locadora: combinado fechado por fora, enviado direto para assinatura.",
    });
    if (!ok) throw new ConflictError("Esta versão já foi decidida.");
    await this.repo.supersedeAccepted(contractId, version.id);
    await this.repo.setAcceptedVersion(contractId, version.id);
    return this.requestSignature(contractId, version.id, userId);
  }

  /** The staff takes back a pending proposal. */
  async withdraw(contractId: string, versionId: string): Promise<void> {
    const version = await this.version(contractId, versionId);
    if (!(await this.repo.decideVersion(version.id, "PROPOSED", { status: "WITHDRAWN" }))) {
      throw new ValidationError("Esta versão já foi decidida.");
    }
  }

  /** The partner accepts — only their own contract, only the pending version, only if nothing changed since. */
  async accept(partnerId: string, contractId: string, versionId: string, meta: DecisionMeta): Promise<PartnerContractVersion> {
    const { contract, version } = await this.partnerVersion(partnerId, contractId, versionId);
    if (!sameTerms(termsSnapshot(contract), version.terms)) {
      await this.repo.decideVersion(version.id, "PROPOSED", { status: "WITHDRAWN" });
      throw new ValidationError("Esta proposta foi alterada pela locadora: aguarde a nova versão.");
    }
    const ok = await this.repo.decideVersion(version.id, "PROPOSED", {
      status: "ACCEPTED",
      decidedIp: meta.ip,
      decidedUserAgent: meta.userAgent,
    });
    if (!ok) throw new ValidationError("Esta proposta já foi decidida.");
    await this.repo.supersedeAccepted(contractId, version.id);
    await this.repo.setAcceptedVersion(contractId, version.id);
    return (await this.repo.findVersion(version.id)) as PartnerContractVersion;
  }

  async reject(partnerId: string, contractId: string, versionId: string, note: string, meta: DecisionMeta): Promise<void> {
    const reason = note.trim();
    if (!reason) throw new ValidationError("Conte o motivo da recusa", { note: "Conte o motivo da recusa" });
    const { version } = await this.partnerVersion(partnerId, contractId, versionId);
    const ok = await this.repo.decideVersion(version.id, "PROPOSED", {
      status: "REJECTED",
      decisionNote: reason.slice(0, 2000),
      decidedIp: meta.ip,
      decidedUserAgent: meta.userAgent,
    });
    if (!ok) throw new ValidationError("Esta proposta já foi decidida.");
  }

  /**
   * From the accepted version: a signature request (draft) with its PDF and
   * the partner as signer — the Assinaturas screen adds the company's signers
   * and sends it to Clicksign. Once per version.
   */
  async requestSignature(contractId: string, versionId: string, userId: string): Promise<string> {
    const version = await this.version(contractId, versionId);
    if (version.status !== "ACCEPTED") {
      throw new ValidationError("Só a versão aceita pelo parceiro vai para assinatura.");
    }
    if (version.signatureRequestId) {
      throw new ConflictError("Esta versão já tem um pedido de assinatura.", { signature: version.signatureRequestId });
    }
    const contract = await this.contract(contractId);
    const partner = await this.repo.findById(contract.partnerId);
    if (!partner) throw new NotFoundError("Partner", contract.partnerId);
    const request = await this.signatures.createForDocument({
      documentId: version.documentId,
      // The contract's other documents go in the SAME envelope: one invitation, one signature flow.
      attachedDocumentIds: version.attachments.map((a) => a.documentId),
      name: `Contrato ${contract.code} (versão ${version.number}) — ${partner.name}`,
      createdByUserId: userId,
    });
    await this.signatures.setSigners(request.id, [
      {
        name: partner.name,
        email: partner.email,
        phone: partner.phone,
        documentation: partner.documentType === "CPF" ? partner.document : null,
        order: 1,
        role: "PARTY",
        notify: "EMAIL",
      },
    ]);
    await this.repo.setVersionSignature(version.id, request.id);
    return request.id;
  }

  private async contract(id: string): Promise<PartnerContract> {
    const contract = await this.repo.findContract(id);
    if (!contract) throw new NotFoundError("PartnerContract", id);
    return contract;
  }

  private async version(contractId: string, versionId: string): Promise<PartnerContractVersion> {
    const version = await this.repo.findVersion(versionId);
    if (!version || version.contractId !== contractId) throw new NotFoundError("PartnerContractVersion", versionId);
    return version;
  }

  /** The partner's own contract and its PENDING version; anything else is a 404 (no hint). */
  private async partnerVersion(partnerId: string, contractId: string, versionId: string) {
    const contract = await this.repo.findContract(contractId);
    if (!contract || contract.partnerId !== partnerId) throw new NotFoundError("PartnerContract", contractId);
    const version = await this.version(contractId, versionId);
    if (version.status !== "PROPOSED") throw new ValidationError("Esta proposta já foi decidida.");
    return { contract, version };
  }
}
