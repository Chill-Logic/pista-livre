import type { CompanyVars } from "../contracts/company-vars";
import type { DocumentService } from "../documents/document.service";
import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import { NotFoundError, ValidationError } from "../shared/errors";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { PartnerContractData } from "./partner.dto";
import type { PartnerContract } from "./partner.entity";
import type { PartnerRepository } from "./partner.repository";
import {
  partnerContractBody,
  partnerContractSignatures,
  type PartnerContractDocVars,
} from "./partner-contract-template";

/**
 * The partner contract's document: a base text merged with the contract's data
 * (`draft`), edited by the staff — with the AI, in the editor — then rendered
 * to PDF with the signature block the server rebuilds (`preview` saves nothing;
 * `generate` attaches the PDF to the contract). Nothing here moves money.
 */
export class PartnerContractDocumentService {
  constructor(
    private readonly repo: PartnerRepository,
    private readonly vehicles: VehicleRepository,
    private readonly documents: DocumentService,
    private readonly htmlPdf: HtmlPdfRenderer,
    private readonly getCompany: () => Promise<CompanyVars>,
  ) {}

  /** The editable body (no signatures — they are fixed and added at render). */
  async draft(contractId: string): Promise<string> {
    return partnerContractBody(await this.vars(contractId));
  }

  /**
   * The body for terms not saved yet ("Novo contrato" › aba Contrato): the
   * same base text, with the code to be generated and no vehicles yet. Saves
   * nothing.
   */
  async draftFromTerms(partnerId: string, data: PartnerContractData): Promise<string> {
    const partner = await this.repo.findById(partnerId);
    if (!partner) throw new NotFoundError("Partner", partnerId);
    const contract: PartnerContract = {
      ...data,
      id: "",
      code: "(gerado ao salvar)",
      partnerId,
      status: "DRAFT",
      notes: data.notes ?? null,
      calculatorScenario: null,
      documentId: null,
      documentGeneratedAt: null,
      acceptedVersionId: null,
      vehicles: [],
      createdAt: new Date(),
    };
    return partnerContractBody({ company: await this.getCompany(), partner, contract, vehicles: [] });
  }

  async preview(contractId: string, bodyHtml: string): Promise<Buffer> {
    const vars = await this.vars(contractId);
    return this.htmlPdf.fromHtml(this.full(bodyHtml, vars), { title: `Contrato ${vars.contract.code} (prévia)` });
  }

  /** Freezes the text as a PDF attached to the contract (the latest one counts). */
  async generate(contractId: string, bodyHtml: string): Promise<PartnerContract> {
    const vars = await this.vars(contractId);
    if (vars.vehicles.length === 0) {
      throw new ValidationError("Inclua os veículos do contrato antes de gerar o documento.");
    }
    const pdf = await this.htmlPdf.fromHtml(this.full(bodyHtml, vars), { title: `Contrato ${vars.contract.code}` });
    const document = await this.documents.attach({
      ownerType: "PARTNER_CONTRACT",
      ownerId: contractId,
      filename: `${vars.contract.code} - ${vars.partner.name}.pdf`,
      contentType: "application/pdf",
      body: pdf,
    });
    await this.repo.setContractDocument(contractId, document.id);
    return (await this.repo.findContract(contractId)) as PartnerContract;
  }

  private full(bodyHtml: string, vars: PartnerContractDocVars): string {
    const body = bodyHtml.trim();
    if (!body) throw new ValidationError("O texto do contrato está vazio");
    return `${body}\n${partnerContractSignatures(vars)}`;
  }

  private async vars(contractId: string): Promise<PartnerContractDocVars> {
    const contract = await this.repo.findContract(contractId);
    if (!contract) throw new NotFoundError("PartnerContract", contractId);
    const partner = await this.repo.findById(contract.partnerId);
    if (!partner) throw new NotFoundError("Partner", contract.partnerId);
    const links = contract.vehicles.filter((v) => !v.leftAt);
    const vehicles = await this.vehicles.findByIds(links.map((v) => v.vehicleId));
    const byId = new Map(vehicles.map((v) => [v.id, v]));
    return {
      company: await this.getCompany(),
      partner,
      contract,
      vehicles: links.flatMap((link) => {
        const v = byId.get(link.vehicleId);
        return v
          ? [{
              brandModel: `${v.brand.name} ${v.model.name}`,
              year: v.year,
              color: v.color,
              plate: v.plate,
              chassis: v.chassis,
              renavam: v.renavam,
              acquisitionValue: link.acquisitionValue,
              offerRate: link.offerRate,
              offerRatePeriod: link.offerRatePeriod,
              joinedAt: link.joinedAt,
            }]
          : [];
      }),
    };
  }
}
