import type { CompanyVars } from "../contracts/company-vars";
import type { DocumentService } from "../documents/document.service";
import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import { NotFoundError, ValidationError } from "../shared/errors";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { PartnerContractData } from "./partner.dto";
import {
  PARTNER_INSTRUMENT_TITLES,
  type PartnerContract,
  type PartnerContractInstrument,
} from "./partner.entity";
import type { PartnerRepository } from "./partner.repository";
import {
  partnerContractBody,
  partnerContractSignatures,
  type PartnerContractDocVars,
} from "./partner-contract-template";
import { partnerInstrumentBody } from "./partner-instrument-template";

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

  /** The base text of another document of the contract (e.g. the contribution term). */
  async instrumentDraft(instrumentId: string): Promise<string> {
    const instrument = await this.instrument(instrumentId);
    return partnerInstrumentBody(instrument.kind, await this.vars(instrument.contractId));
  }

  async previewInstrument(instrumentId: string, bodyHtml: string): Promise<Buffer> {
    const instrument = await this.instrument(instrumentId);
    const vars = await this.vars(instrument.contractId);
    return this.htmlPdf.fromHtml(this.full(bodyHtml, vars), {
      title: `${PARTNER_INSTRUMENT_TITLES[instrument.kind]} ${vars.contract.code} (prévia)`,
    });
  }

  /** Freezes another document's text as a PDF attached to the contract (the latest one counts). */
  async generateInstrument(instrumentId: string, bodyHtml: string): Promise<PartnerContractInstrument> {
    const instrument = await this.instrument(instrumentId);
    const vars = await this.vars(instrument.contractId);
    if (vars.vehicles.length === 0) {
      throw new ValidationError("Inclua os veículos do contrato antes de gerar o documento.");
    }
    const title = PARTNER_INSTRUMENT_TITLES[instrument.kind];
    const pdf = await this.htmlPdf.fromHtml(this.full(bodyHtml, vars), { title: `${title} ${vars.contract.code}` });
    const document = await this.documents.attach({
      ownerType: "PARTNER_CONTRACT",
      ownerId: instrument.contractId,
      filename: `${vars.contract.code} - ${title} - ${vars.partner.name}.pdf`,
      contentType: "application/pdf",
      body: pdf,
    });
    await this.repo.setInstrumentDocument(instrument.id, document.id);
    return (await this.repo.findInstrument(instrument.id)) as PartnerContractInstrument;
  }

  private async instrument(id: string): Promise<PartnerContractInstrument> {
    const instrument = await this.repo.findInstrument(id);
    if (!instrument) throw new NotFoundError("Documento do contrato", id);
    return instrument;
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
    const instruments = (await this.repo.listInstruments(contractId)).map((i) => i.kind);
    return {
      company: await this.getCompany(),
      partner,
      contract,
      instruments,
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
              offerWeekly: link.offerWeekly,
              offerMonthly: link.offerMonthly,
              joinedAt: link.joinedAt,
              titledToCompany: v.titleHolder === null,
            }]
          : [];
      }),
    };
  }
}
