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

const SLOT = "{{{clauses}}}";

interface Company {
  legalName: string;
  cnpj: string;
  address: string;
  zip: string;
  representative: string;
  city: string;
}

const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const dShort = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const dLong = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});
const RATE_PERIODS: Record<string, string> = {
  DAILY: "diária",
  WEEKLY: "semanal",
  MONTHLY: "mensal",
  YEARLY: "anual",
};

function money(v: number | null | undefined): string {
  return v == null ? "" : brl.format(v);
}
function short(d: Date | string | null | undefined): string {
  if (!d) return "";
  return dShort.format(new Date(d));
}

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
    private readonly company: Company,
  ) {}

  listByLead(leadId: string): Promise<Proposal[]> {
    return this.proposals.findByLeadId(leadId);
  }

  async getById(id: string): Promise<Proposal> {
    const proposal = await this.proposals.findById(id);
    if (!proposal) throw new NotFoundError("Proposal", id);
    return proposal;
  }

  /** Monta as variáveis da proposta a partir do lead + veículo + termos. */
  private async buildVariables(
    leadId: string,
    inputs: ProposalInputs,
  ): Promise<Record<string, unknown>> {
    const lead = await this.leads.findById(leadId);
    if (!lead) throw new NotFoundError("Lead", leadId);

    let vehicleVars = {
      brandModel: "",
      year: "",
      color: "",
      plate: "",
      km: "",
    };
    if (inputs.vehicleId) {
      const vehicle = await this.vehicles.findById(inputs.vehicleId);
      if (vehicle) {
        const km = await this.mileageReader(vehicle.id);
        vehicleVars = {
          brandModel: `${vehicle.brand.name} ${vehicle.model.name}`,
          year: String(vehicle.year),
          color: vehicle.color ?? "",
          plate: vehicle.plate,
          km: km != null ? `${km.toLocaleString("pt-BR")} km` : "",
        };
      }
    }

    return {
      lead: {
        name: lead.name,
        phone: lead.phone,
        email: lead.email ?? "",
      },
      vehicle: vehicleVars,
      proposal: {
        rate: money(inputs.rate),
        ratePeriod: inputs.ratePeriod
          ? (RATE_PERIODS[inputs.ratePeriod] ?? inputs.ratePeriod)
          : "",
        cautionTotal: money(inputs.cautionTotal),
        startDate: short(inputs.startDate),
        notes: inputs.notes ?? "",
        place: `${this.company.city}, ${dLong.format(new Date())}`,
      },
      company: {
        legalName: this.company.legalName,
        cnpj: this.company.cnpj,
        address: this.company.address,
        zip: this.company.zip,
        representative: this.company.representative,
        city: this.company.city,
      },
    };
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
