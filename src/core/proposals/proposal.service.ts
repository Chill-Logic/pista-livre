import { NotFoundError, ValidationError } from "../shared/errors";
import type { TemplateRenderer } from "../ports/template-renderer.port";
import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { LeadRepository } from "../crm/crm.repository";
import type { DocumentService } from "../documents/document.service";
import type { DocumentCategoryRepository } from "../document-categories/document-category.repository";
import type {
  Proposal,
  ProposalInputs,
  ProposalTemplate,
} from "./proposal.entity";
import type { ProposalRepository } from "./proposal.repository";
import type { ProposalTemplateRepository } from "./proposal.repository";
import type { VariableSchemaProvider } from "../ports/variable-schema.port";
import type { CompanyVars } from "../contracts/company-vars";
import {
  describeCatalog,
  resolveVariables,
} from "../contracts/variable-catalog";
import type { VariableCatalogDto } from "../contracts/variable-catalog.types";
import type { DocumentVariableSource } from "../contracts/variable-source.port";
import { PROPOSAL_CATALOG } from "./proposal-variables";

const SLOT = "{{{clauses}}}";

/**
 * Geração da "Proposta de locação" (minuta) — versão enxuta do contrato,
 * atrelada a um LEAD (sem Rental/Customer/CNH). As variáveis vêm do lead + do
 * veículo escolhido (com km, se houver leitura) + dos termos que o staff
 * preenche. As cláusulas OPCIONAIS marcadas preenchem o slot {{{clauses}}}.
 */
export class ProposalService {
  constructor(
    private readonly proposals: ProposalRepository,
    private readonly templates: ProposalTemplateRepository,
    private readonly leads: LeadRepository,
    private readonly vehicles: VehicleRepository,
    private readonly mileageReader: (
      vehicleId: string,
    ) => Promise<number | null>,
    private readonly documents: DocumentService,
    private readonly docCategories: DocumentCategoryRepository,
    private readonly renderer: TemplateRenderer,
    private readonly htmlPdf: HtmlPdfRenderer,
    /** Lessor data, resolved per call (DB company, env fallback). */
    private readonly getCompany: () => Promise<CompanyVars>,
    private readonly schema: VariableSchemaProvider,
    private readonly varSource: DocumentVariableSource,
  ) {}

  listByLead(leadId: string): Promise<Proposal[]> {
    return this.proposals.findByLeadId(leadId);
  }

  async getById(id: string): Promise<Proposal> {
    const proposal = await this.proposals.findById(id);
    if (!proposal) throw new NotFoundError("Proposal", id);
    return proposal;
  }

  /** The variable catalog for the editor (single source of truth, see catalog). */
  describeVariables(): VariableCatalogDto {
    return describeCatalog(PROPOSAL_CATALOG, this.schema);
  }

  /**
   * Monta as variáveis da proposta a partir do lead + veículo + termos. Valores
   * e catálogo do editor saem do MESMO PROPOSAL_CATALOG, então o que o usuário
   * insere é exatamente o que resolve aqui.
   */
  private async buildVariables(
    leadId: string,
    inputs: ProposalInputs,
  ): Promise<Record<string, unknown>> {
    const lead = await this.leads.findById(leadId);
    if (!lead) throw new NotFoundError("Lead", leadId);

    const vehicle = inputs.vehicleId
      ? await this.vehicles.findById(inputs.vehicleId)
      : null;
    const [mileage, company, rows] = await Promise.all([
      vehicle ? this.mileageReader(vehicle.id) : Promise.resolve(null),
      this.getCompany(),
      this.varSource.proposalRows(leadId, vehicle?.id ?? null),
    ]);

    return resolveVariables(PROPOSAL_CATALOG, this.schema, {
      lead,
      vehicle,
      mileage,
      inputs,
      company,
      rows,
    });
  }

  /** Assembles base + cláusulas marcadas e faz o merge — HTML para o preview. */
  async buildDraft(input: {
    leadId: string;
    templateId: string;
    inputs: ProposalInputs;
    selectedClauses: string[];
  }): Promise<{ html: string; template: ProposalTemplate }> {
    const template = await this.templates.findById(input.templateId);
    if (!template) throw new NotFoundError("ProposalTemplate", input.templateId);

    const selected = new Set(input.selectedClauses);
    const clausesHtml = template.clauses
      .filter((c) => selected.has(c.key))
      .map((c) => c.html)
      .join("\n");
    const assembled = template.bodyHtml.split(SLOT).join(clausesHtml);

    const variables = await this.buildVariables(input.leadId, input.inputs);
    const html = this.renderer.merge(assembled, variables);
    return { html, template };
  }

  /**
   * Renderiza o HTML (possivelmente editado) para PDF SEM persistir nada — a
   * prévia da proposta antes de emitir (nenhum Document, nenhuma Proposal).
   */
  async renderPreview(html: string): Promise<Buffer> {
    const content = html.trim();
    if (!content) throw new ValidationError("O conteúdo da proposta está vazio");
    return this.htmlPdf.fromHtml(content, { title: "Proposta de locação" });
  }

  /**
   * Persiste a proposta: snapshot do HTML (possivelmente editado) + variáveis,
   * renderiza o PDF, guarda como Document(ownerType=LEAD) e cria a Proposal SENT.
   */
  async finalize(input: {
    leadId: string;
    templateId: string;
    inputs: ProposalInputs;
    selectedClauses: string[];
    editedHtml: string;
  }): Promise<Proposal> {
    const html = input.editedHtml.trim();
    if (!html) throw new ValidationError("O conteúdo da proposta está vazio");

    const template = await this.templates.findById(input.templateId);
    const variables = await this.buildVariables(input.leadId, input.inputs);

    const pdf = await this.htmlPdf.fromHtml(html, {
      title: "Proposta de locação",
    });

    const category = (await this.docCategories.listByOwnerType("LEAD")).find(
      (c) => c.slug === "proposta",
    );

    const stamp = new Date().toISOString().slice(0, 10);
    const document = await this.documents.attach({
      ownerType: "LEAD",
      ownerId: input.leadId,
      categoryId: category?.id ?? null,
      filename: `proposta-${stamp}.pdf`,
      contentType: "application/pdf",
      body: pdf,
    });

    return this.proposals.create({
      leadId: input.leadId,
      templateId: template?.id ?? null,
      templateVersion: template?.version ?? 0,
      vehicleId: input.inputs.vehicleId,
      selectedClauses: input.selectedClauses,
      renderedHtml: html,
      variables,
      documentId: document.id,
      status: "SENT",
    });
  }

  markRejected(id: string, reason: string): Promise<Proposal> {
    const detail = reason.trim();
    if (!detail) throw new ValidationError("Informe o motivo da recusa");
    return this.proposals.updateStatus(id, "REJECTED", detail);
  }

  markAccepted(id: string): Promise<Proposal> {
    return this.proposals.updateStatus(id, "ACCEPTED", null);
  }

  async delete(id: string): Promise<void> {
    const proposal = await this.getById(id);
    if (proposal.documentId) {
      try {
        await this.documents.delete(proposal.documentId);
      } catch {
        // documento pode já ter sido removido
      }
    }
    await this.proposals.delete(id);
  }
}
