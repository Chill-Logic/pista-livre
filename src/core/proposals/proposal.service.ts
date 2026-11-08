import { NotFoundError, ValidationError } from "../shared/errors";
import { proposalFileName } from "../shared/document-name";
import type { TemplateRenderer } from "../ports/template-renderer.port";
import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { LeadRepository } from "../crm/crm.repository";
import type { CrmService } from "../crm/crm.service";
import type { Lead } from "../crm/lead.entity";
import type { DocumentService } from "../documents/document.service";
import type { DocumentCategoryRepository } from "../document-categories/document-category.repository";
import type {
  Proposal,
  ProposalInputs,
  ProposalRecipient,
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

/** Alvo da proposta: um lead do funil, ou um destinatário digitado (avulsa). */
export interface ProposalTarget {
  leadId: string | null;
  /** Só usado quando não há lead — o nome é obrigatório nesse caso. */
  recipient: ProposalRecipient | null;
}

/**
 * Geração da "Proposta de locação" (minuta) — versão enxuta do contrato, sem
 * Rental/Customer/CNH. As variáveis vêm do destinatário + do veículo escolhido
 * (com km, se houver leitura) + dos termos que o staff preenche. As cláusulas
 * OPCIONAIS marcadas preenchem o slot {{{clauses}}}.
 *
 * O destinatário pode ser um LEAD (fluxo do CRM) ou alguém digitado na hora
 * (proposta AVULSA): a minuta é material de venda, e exigir cadastro no funil
 * só pra mandar um PDF no WhatsApp inventava lead que ninguém quis criar.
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
    private readonly crm: CrmService,
  ) {}

  listByLead(leadId: string): Promise<Proposal[]> {
    return this.proposals.findByLeadId(leadId);
  }

  /** Todas as propostas (avulsas e de lead) — a tela global. `null` = sem corte. */
  listRecent(limit: number | null = 200): Promise<Proposal[]> {
    return this.proposals.listRecent(limit);
  }

  byIds(ids: string[]): Promise<Proposal[]> {
    return ids.length ? this.proposals.findByIds(ids) : Promise.resolve([]);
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
   * Quem recebe a proposta. Com lead, o lead manda (é o dado vivo); sem lead, o
   * que foi digitado — e aí o nome é obrigatório, senão o PDF sai endereçado a
   * ninguém e a lista fica ilegível.
   */
  private async resolveRecipient(
    target: ProposalTarget,
  ): Promise<ProposalRecipient> {
    if (target.leadId) {
      const lead = await this.leads.findById(target.leadId);
      if (!lead) throw new NotFoundError("Lead", target.leadId);
      return { name: lead.name, phone: lead.phone, email: lead.email ?? null };
    }
    const name = target.recipient?.name?.trim();
    if (!name) throw new ValidationError("Informe para quem é a proposta");
    return {
      name,
      phone: target.recipient?.phone?.trim() || null,
      email: target.recipient?.email?.trim() || null,
    };
  }

  /**
   * Monta as variáveis da proposta a partir do destinatário + veículo + termos.
   * Valores e catálogo do editor saem do MESMO PROPOSAL_CATALOG, então o que o
   * usuário insere é exatamente o que resolve aqui.
   */
  private async buildVariables(
    target: ProposalTarget,
    inputs: ProposalInputs,
  ): Promise<{
    variables: Record<string, unknown>;
    recipient: ProposalRecipient;
  }> {
    const recipient = await this.resolveRecipient(target);

    const vehicle = inputs.vehicleId
      ? await this.vehicles.findById(inputs.vehicleId)
      : null;
    const [mileage, company, rows] = await Promise.all([
      vehicle ? this.mileageReader(vehicle.id) : Promise.resolve(null),
      this.getCompany(),
      this.varSource.proposalRows(target.leadId, vehicle?.id ?? null),
    ]);

    return {
      recipient,
      variables: resolveVariables(PROPOSAL_CATALOG, this.schema, {
        recipient,
        vehicle,
        mileage,
        inputs,
        company,
        rows,
      }),
    };
  }

  /** Assembles base + cláusulas marcadas e faz o merge — HTML para o preview. */
  async buildDraft(input: {
    target: ProposalTarget;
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

    const { variables } = await this.buildVariables(input.target, input.inputs);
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
   * renderiza o PDF e cria a Proposal SENT.
   *
   * O PDF pertence ao LEAD quando há um (assim continua aparecendo na pasta do
   * lead, como sempre); na proposta avulsa não existe dono anterior, então o
   * dono é a PRÓPRIA proposta — e por isso ela nasce antes do documento.
   */
  async finalize(input: {
    target: ProposalTarget;
    templateId: string;
    inputs: ProposalInputs;
    selectedClauses: string[];
    editedHtml: string;
  }): Promise<Proposal> {
    const html = input.editedHtml.trim();
    if (!html) throw new ValidationError("O conteúdo da proposta está vazio");

    const template = await this.templates.findById(input.templateId);
    const { variables, recipient } = await this.buildVariables(
      input.target,
      input.inputs,
    );

    const pdf = await this.htmlPdf.fromHtml(html, {
      title: "Proposta de locação",
    });

    const proposal = await this.proposals.create({
      leadId: input.target.leadId,
      recipientName: recipient.name,
      recipientPhone: recipient.phone,
      recipientEmail: recipient.email,
      templateId: template?.id ?? null,
      templateVersion: template?.version ?? 0,
      vehicleId: input.inputs.vehicleId,
      selectedClauses: input.selectedClauses,
      renderedHtml: html,
      variables,
      documentId: null,
      status: "SENT",
    });

    const ownerType = input.target.leadId ? "LEAD" : "PROPOSAL";
    const ownerId = input.target.leadId ?? proposal.id;
    const category = (await this.docCategories.listByOwnerType(ownerType)).find(
      (c) => c.slug === "proposta",
    );

    const document = await this.documents.attach({
      ownerType,
      ownerId,
      categoryId: category?.id ?? null,
      filename: proposalFileName({ recipientName: recipient.name }),
      contentType: "application/pdf",
      body: pdf,
    });

    return this.proposals.setDocument(proposal.id, document.id);
  }

  /**
   * Puxa uma proposta AVULSA para o funil: cria o lead com o contato que já
   * estava congelado nela e amarra os dois. Sem isto a avulsa era um beco sem
   * saída — a pessoa respondia "topo" e não havia onde registrar o follow-up.
   *
   * Contato editável de propósito: o telefone é opcional na proposta e
   * OBRIGATÓRIO no lead, então quem converte completa o que faltar.
   */
  async convertToLead(input: {
    proposalId: string;
    name: string;
    phone: string;
    email: string | null;
    userId?: string | null;
  }): Promise<Lead> {
    const proposal = await this.getById(input.proposalId);
    if (proposal.leadId) {
      throw new ValidationError("Esta proposta já está ligada a um lead");
    }

    const touch = { landing: "/gestao/propostas", touchAt: new Date() };
    const lead = await this.crm.createLead({
      name: input.name,
      phone: input.phone,
      email: input.email,
      first: touch,
      last: touch,
    });

    await this.proposals.attachToLead(proposal.id, lead.id);

    // Quem já recebeu proposta não está mais em "Novo": aceita está a caminho
    // do contrato; emitida está em qualificação/negociação.
    const moved = await this.crm.moveStatus(
      lead.id,
      proposal.status === "ACCEPTED" ? "CONTRACT" : "QUALIFYING",
      input.userId,
    );
    await this.crm.addActivity(
      lead.id,
      "NOTE",
      `Lead criado a partir de uma proposta avulsa emitida em ${proposal.createdAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
      input.userId,
    );

    return moved;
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
