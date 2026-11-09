import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import type { SignatureRequestService } from "../signatures/signature-request.service";
import type { PartnerContract, PartnerContractVersion } from "./partner.entity";
import type { PartnerRepository } from "./partner.repository";
import type { PartnerContractDocumentService } from "./partner-contract-document.service";
import { sameTerms, termsSnapshot } from "./partner-terms";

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
  ) {}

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
    await this.repo.withdrawPending(contractId);
    return this.repo.createVersion({
      contractId,
      terms: termsSnapshot(withPdf),
      bodyHtml: bodyHtml.trim(),
      documentId: withPdf.documentId as string,
      proposedByUserId: userId,
    });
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
