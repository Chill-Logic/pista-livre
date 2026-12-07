import { NotFoundError, ValidationError } from "../shared/errors";
import type { EventBus } from "../ports/event-bus.port";
import { slugify } from "../shared/slug";
import type { CompanyRepository } from "../companies/company.repository";
import type { DocumentService } from "../documents/document.service";
import { channelPreset, staffLeadOrigin } from "./channel-presets";
import type {
  CampaignLink,
  CreateCampaignLinkInput,
} from "./campaign-link.entity";
import { DISCARD_REASONS, isTerminalLeadStatus, lostReasonLabel, samePerson } from "./lead.entity";
import type { LeadQualification } from "./lead.entity";
import type {
  CreateLeadInput,
  Lead,
  LeadActivity,
  LeadActivityType,
  LeadStatus,
} from "./lead.entity";
import type {
  CampaignLinkRepository,
  LeadActivityRepository,
  LeadRepository,
  LeadSourceStat,
} from "./crm.repository";

/**
 * CRM use-cases: campaign links (tracked per channel, reusable) and leads
 * (captured on the public landing, first/last-touch attribution). Kept thin and
 * coupled to the rental lifecycle — não é CRM genérico.
 */
export class CrmService {
  constructor(
    private readonly links: CampaignLinkRepository,
    private readonly leads: LeadRepository,
    private readonly activities: LeadActivityRepository,
    private readonly companies: CompanyRepository,
    private readonly documents: DocumentService,
    /** Lead arrivals reach the bell (optional: scripts build the service without it). */
    private readonly events?: EventBus,
  ) {}

  private async companyId(): Promise<string | null> {
    const company = await this.companies.getCurrent();
    return company?.id ?? null;
  }

  // ---- Campaign links ----

  async createCampaignLink(
    input: CreateCampaignLinkInput,
  ): Promise<CampaignLink> {
    const label = input.label.trim();
    const campaign = input.utmCampaign.trim();
    if (!label) throw new ValidationError("Dê um nome ao link");
    if (!input.channel) throw new ValidationError("Escolha o canal");
    // Preset resolve source/medium; "outro" exige preencher manualmente.
    const preset = channelPreset(input.channel);
    const utmSource = (input.utmSource || preset?.utmSource || "").trim();
    const utmMedium = (input.utmMedium || preset?.utmMedium || "").trim();
    if (!utmSource || !utmMedium) {
      throw new ValidationError("Informe origem e mídia (utm source/medium)");
    }
    if (!campaign) throw new ValidationError("Informe o nome da campanha");

    const code = `${slugify(label).slice(0, 24) || "link"}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    return this.links.create({
      label,
      channel: input.channel,
      utmSource,
      utmMedium,
      utmCampaign: campaign,
      utmTerm: input.utmTerm?.trim() || null,
      utmContent: input.utmContent?.trim() || null,
      isTest: input.isTest ?? false,
      code,
      companyId: await this.companyId(),
    });
  }

  listCampaignLinks(): Promise<CampaignLink[]> {
    return this.links.listAll();
  }

  resolveLink(code: string): Promise<CampaignLink | null> {
    return this.links.findByCode(code);
  }

  async deleteCampaignLink(id: string): Promise<void> {
    const link = await this.links.findById(id);
    if (!link) throw new NotFoundError("Link de campanha", id);
    await this.links.delete(id);
  }

  // ---- Leads ----

  /** Public capture. Validates the essentials; attribution is trusted as-is. */
  async createLead(input: CreateLeadInput): Promise<Lead> {
    const name = input.name.trim();
    const phone = input.phone.trim();
    if (name.length < 2) throw new ValidationError("Informe seu nome");
    if (phone.replace(/\D/g, "").length < 10) {
      throw new ValidationError("Informe um telefone válido com DDD");
    }
    // Lead herda isTest da campanha (campanha de teste → lead de teste).
    let isTest = input.isTest ?? false;
    if (!isTest && input.campaignLinkId) {
      const link = await this.links.findById(input.campaignLinkId);
      if (link?.isTest) isTest = true;
    }
    const lead = await this.leads.create({
      ...input,
      name,
      phone,
      email: input.email?.trim() || null,
      desiredVehicle: input.desiredVehicle?.trim() || null,
      isTest,
      companyId: await this.companyId(),
    });
    this.events?.publish({ type: "lead.created", payload: { id: lead.id, name: lead.name, isTest: lead.isTest } });
    return lead;
  }

  /**
   * OUTBOUND: lead criado pelo staff (prospecção/indicação/balcão…). A origem
   * escolhida vira a atribuição (first=last touch), então entra no funil "por
   * origem" junto com os inbound. Registra na trilha quem/como criou.
   */
  async createStaffLead(
    input: {
      name: string;
      phone: string;
      email?: string | null;
      desiredModelId?: string | null;
      desiredVehicle?: string | null;
      origin: string;
      note?: string | null;
    },
    userId?: string | null,
  ): Promise<Lead> {
    const name = input.name.trim();
    const phone = input.phone.trim();
    if (name.length < 2) throw new ValidationError("Informe o nome");
    if (phone.replace(/\D/g, "").length < 10) {
      throw new ValidationError("Informe um telefone válido com DDD");
    }
    const preset = staffLeadOrigin(input.origin);
    if (!preset) throw new ValidationError("Escolha a origem do lead");

    const touch = {
      utmSource: preset.utmSource,
      utmMedium: preset.utmMedium,
      utmCampaign: null,
      utmTerm: null,
      utmContent: null,
      referrer: "manual",
      landing: null,
      touchAt: new Date(),
    };
    const lead = await this.leads.create({
      name,
      phone,
      email: input.email?.trim() || null,
      desiredModelId: input.desiredModelId ?? null,
      desiredVehicle: input.desiredVehicle?.trim() || null,
      first: touch,
      last: touch,
      companyId: await this.companyId(),
    });
    await this.activities.create({
      leadId: lead.id,
      type: "NOTE",
      note: `Lead criado manualmente — origem: ${preset.label}${input.note?.trim() ? ` · ${input.note.trim()}` : ""}`,
      createdByUserId: userId ?? null,
    });
    return lead;
  }

  /**
   * The OPEN lead (not won/lost) of the same person — same first name and the
   * same phone or e-mail —
   * so a public form filled again reuses it instead of opening a duplicate.
   * A sandbox start only matches sandbox leads and a real one only real ones.
   * The most recent wins when there are several (old duplicates).
   */
  async findOpenLeadByContact(contact: {
    name: string;
    phone: string;
    email: string | null;
    isTest: boolean;
  }): Promise<Lead | null> {
    const match = (await this.leads.listAll())
      .filter(
        (l) =>
          !isTerminalLeadStatus(l.status) &&
          l.isTest === contact.isTest &&
          samePerson(contact, l),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return match[0] ?? null;
  }

  /**
   * The same person came back through a public form: the lead keeps its
   * history and stage; the visit becomes the last touch, what was missing is
   * filled (never overwritten) and the trail says what was typed this time.
   */
  async recordPublicReturn(
    leadId: string,
    input: {
      name: string;
      phone: string;
      email: string | null;
      desiredModelId: string | null;
      desiredVehicle: string | null;
      last: CreateLeadInput["last"];
      channel: string;
    },
  ): Promise<Lead> {
    const lead = await this.getLead(leadId);
    await this.leads.update(leadId, {
      last: input.last,
      ...(!lead.email && input.email ? { email: input.email.trim() } : {}),
      ...(!lead.desiredModelId && !lead.desiredVehicle && input.desiredModelId
        ? { desiredModelId: input.desiredModelId }
        : {}),
      ...(!lead.desiredModelId && !lead.desiredVehicle && !input.desiredModelId && input.desiredVehicle
        ? { desiredVehicle: input.desiredVehicle.trim() }
        : {}),
    });
    const typed = [
      input.name.trim() !== lead.name.trim() ? `nome "${input.name.trim()}"` : null,
      input.phone.replace(/\D/g, "") !== lead.phone.replace(/\D/g, "")
        ? `telefone ${input.phone.trim()}`
        : null,
      input.email && input.email.trim().toLowerCase() !== (lead.email ?? "").toLowerCase()
        ? `e-mail ${input.email.trim()}`
        : null,
    ].filter(Boolean);
    await this.activities.create({
      leadId,
      type: "NOTE",
      note: [
        `Preencheu o formulário de novo (${input.channel}) — continuou neste lead em vez de abrir outro.`,
        typed.length ? `Desta vez informou ${typed.join(", ")}.` : null,
      ]
        .filter(Boolean)
        .join("\n"),
      createdByUserId: null,
    });
    return this.getLead(leadId);
  }

  /** Campaign marked as sandbox (its leads stay out of the metrics). */
  async isTestCampaign(campaignLinkId: string): Promise<boolean> {
    return (await this.links.findById(campaignLinkId))?.isTest ?? false;
  }

  listLeads(): Promise<Lead[]> {
    return this.leads.listAll();
  }

  leadsByIds(ids: string[]): Promise<Lead[]> {
    return this.leads.findByIds(ids);
  }

  async getLead(id: string): Promise<Lead> {
    const lead = await this.leads.findById(id);
    if (!lead) throw new NotFoundError("Lead", id);
    return lead;
  }

  /**
   * Muda o estágio. LOST captura o motivo (NUNCA é limpo — é registro histórico).
   * Retomada NÃO passa por aqui: um lead perdido/ganho é terminal; reabrir cria
   * uma CÓPIA (ver `reopenLead`).
   */
  async moveStatus(
    id: string,
    status: LeadStatus,
    userId?: string | null,
  ): Promise<Lead> {
    await this.leads.updateStatus(id, status);
    await this.activities.create({
      leadId: id,
      type: "STATUS_CHANGE",
      note: status, // a UI traduz o código
      createdByUserId: userId ?? null,
    });
    return this.getLead(id);
  }

  /**
   * Marca como perdido com motivos MAPEADOS (checkboxes → `lostReasons`) + uma
   * observação livre opcional. Nunca é limpo (histórico); retomar cria cópia.
   */
  async markLost(
    id: string,
    reasons: string[],
    note: string | undefined,
    userId?: string | null,
  ): Promise<Lead> {
    const codes = reasons.filter(Boolean);
    if (codes.length === 0) {
      throw new ValidationError("Selecione ao menos um motivo da perda");
    }
    const detail = note?.trim() || null;
    await this.leads.updateStatus(id, "LOST");
    await this.leads.update(id, { lostReasons: codes, lostReason: detail });
    await this.activities.create({
      leadId: id,
      type: "STATUS_CHANGE",
      note: "LOST",
      createdByUserId: userId ?? null,
    });
    const labels = codes.map(lostReasonLabel).join(", ");
    await this.activities.create({
      leadId: id,
      type: "NOTE",
      note: `Motivo da perda: ${labels}${detail ? ` · ${detail}` : ""}`,
      createdByUserId: userId ?? null,
    });
    return this.getLead(id);
  }

  /**
   * Retomar um lead perdido/ganho: cria uma CÓPIA (nova tentativa), linkada à
   * origem (`reopenedFromId`) com o motivo da retomada. O lead original fica
   * INTACTO (status e `lostReason` preservados) — é assim que se faz em SDR:
   * cada tentativa é um registro, e a cadeia guarda todos os motivos de perda e
   * retomada. Retorna a nova cópia.
   */
  async reopenLead(
    id: string,
    reason: string,
    userId?: string | null,
  ): Promise<Lead> {
    const origin = await this.getLead(id);
    const r = reason.trim();
    if (!r) throw new ValidationError("Informe o motivo da retomada");

    const copy = await this.leads.create({
      name: origin.name,
      phone: origin.phone,
      email: origin.email,
      desiredModelId: origin.desiredModelId,
      desiredVehicle: origin.desiredVehicle,
      campaignLinkId: origin.campaignLinkId,
      isTest: origin.isTest,
      reopenedFromId: origin.id,
      reopenReason: r,
      first: origin.first,
      last: origin.last,
      companyId: await this.companyId(),
    });

    await this.activities.create({
      leadId: copy.id,
      type: "NOTE",
      note: `Lead retomado (origem estava ${origin.status}). Motivo: ${r}`,
      createdByUserId: userId ?? null,
    });
    await this.activities.create({
      leadId: origin.id,
      type: "NOTE",
      note: "Retomado em uma nova tentativa (cópia)",
      createdByUserId: userId ?? null,
    });
    return copy;
  }

  /**
   * Qualificação respondida pelo PRÓPRIO lead no questionário público. Grava as
   * respostas e empurra o funil pra QUALIFYING quando ele ainda estava no topo
   * (NEW/CONTACTED) — quem já andou mais não volta pra trás.
   */
  async saveQualification(
    leadId: string,
    input: LeadQualification,
  ): Promise<Lead> {
    const lead = await this.getLead(leadId);
    await this.leads.update(leadId, {
      workApps: input.workApps,
      appsExperience: input.appsExperience,
      incomeType: input.incomeType,
      wantsOwnVehicle: input.wantsOwnVehicle,
      qualifiedAt: new Date(),
    });
    if (lead.status === "NEW" || lead.status === "CONTACTED") {
      await this.leads.updateStatus(leadId, "QUALIFYING");
      await this.activities.create({
        leadId,
        type: "STATUS_CHANGE",
        note: "QUALIFYING",
        createdByUserId: null,
      });
    }
    await this.activities.create({
      leadId,
      type: "NOTE",
      note: "Respondeu a qualificação no questionário",
      createdByUserId: null,
    });
    return this.getLead(leadId);
  }

  /** Plano escolhido pelo lead no questionário (interesse, não contrato). */
  async setInterestedPlan(
    leadId: string,
    planId: string,
    planName: string,
  ): Promise<Lead> {
    await this.getLead(leadId);
    await this.leads.update(leadId, { interestedPlanId: planId });
    await this.activities.create({
      leadId,
      type: "NOTE",
      note: `Escolheu o plano "${planName}" no questionário`,
      createdByUserId: null,
    });
    return this.getLead(leadId);
  }

  /** Cadastro enviado pelo lead: registra na trilha e move pra DOCUMENTS. */
  async markDocumentsSubmitted(leadId: string, note: string): Promise<void> {
    const lead = await this.getLead(leadId);
    this.events?.publish({
      type: "lead.documents_submitted",
      payload: { id: lead.id, name: lead.name, isTest: lead.isTest },
    });
    if (!isTerminalLeadStatus(lead.status) && lead.status !== "CONTRACT") {
      await this.leads.updateStatus(leadId, "DOCUMENTS");
      await this.activities.create({
        leadId,
        type: "STATUS_CHANGE",
        note: "DOCUMENTS",
        createdByUserId: null,
      });
    }
    await this.activities.create({
      leadId,
      type: "NOTE",
      note,
      createdByUserId: null,
    });
  }

  updateNotes(id: string, notes: string): Promise<Lead> {
    return this.leads.update(id, { notes: notes.trim() || null });
  }

  async addActivity(
    leadId: string,
    type: LeadActivityType,
    note: string,
    userId?: string | null,
  ): Promise<LeadActivity> {
    await this.getLead(leadId); // 404 se não existe
    return this.activities.create({
      leadId,
      type,
      note: note.trim() || null,
      createdByUserId: userId ?? null,
    });
  }

  listActivities(leadId: string): Promise<LeadActivity[]> {
    return this.activities.listByLead(leadId);
  }

  activitiesByIds(ids: string[]): Promise<LeadActivity[]> {
    return this.activities.findByIds(ids);
  }

  /** Apaga os documentos do lead (proposta PDF + anexos de atividade) para não
   *  deixar arquivo órfão no storage quando o lead é removido. */
  private async cleanupLeadDocuments(leadId: string): Promise<void> {
    const activities = await this.activities.listByLead(leadId);
    await this.documents.deleteByOwner("LEAD", leadId);
    for (const a of activities) {
      await this.documents.deleteByOwner("LEAD_ACTIVITY", a.id);
    }
  }

  async deleteLead(id: string): Promise<void> {
    await this.cleanupLeadDocuments(id);
    await this.leads.delete(id);
  }

  /** Limpa TODOS os leads de teste (sandbox) de uma vez — eles poluem o funil.
   *  Retorna quantos foram removidos. */
  async deleteTestLeads(): Promise<number> {
    const test = (await this.leads.listAll()).filter((l) => l.isTest);
    for (const lead of test) await this.cleanupLeadDocuments(lead.id);
    return this.leads.deleteAllTest();
  }

  /**
   * Liga o lead ao CADASTRO recém-criado. NÃO marca ganho: o cadastro existe
   * porque o contrato precisa dele para qualificar as partes — quem fecha o
   * funil é a assinatura (ver markWonByContract). Enquanto isso o lead anda até
   * "Documentos", que é o que de fato aconteceu: temos os dados dele.
   * Idempotente: se já está ligado a esse cliente, não faz nada.
   */
  async linkLeadToCustomer(
    leadId: string,
    customerId: string,
    userId?: string | null,
  ): Promise<void> {
    const lead = await this.leads.findById(leadId);
    if (!lead || lead.customerId === customerId) return; // some/já vinculado
    await this.leads.update(leadId, { customerId });
    // Não rebaixa quem já está mais à frente, nem mexe em terminal (WON/LOST).
    if (!isTerminalLeadStatus(lead.status) && lead.status !== "CONTRACT") {
      await this.leads.updateStatus(leadId, "DOCUMENTS");
      await this.activities.create({
        leadId,
        type: "STATUS_CHANGE",
        note: "DOCUMENTS",
        createdByUserId: userId ?? null,
      });
    }
    await this.activities.create({
      leadId,
      type: "NOTE",
      note: "Cadastro do cliente criado",
      createdByUserId: userId ?? null,
    });
  }

  /**
   * GANHO: o contrato deste cliente foi assinado. É o único caminho para WON —
   * antes, "criar cliente" era o que ganhava o lead, e isso acontecia ANTES da
   * assinatura (um lead que nunca assinou entrava no funil como ganho).
   *
   * Idempotente e silencioso quando não há lead: contrato de cliente que nunca
   * passou pelo CRM (base antiga, renovação) simplesmente não tem funil pra
   * fechar.
   */
  async markWonByContract(
    customerId: string,
    userId?: string | null,
  ): Promise<void> {
    const lead = await this.leads.findByCustomerId(customerId);
    if (!lead || lead.status === "WON") return;
    await this.leads.updateStatus(lead.id, "WON");
    await this.activities.create({
      leadId: lead.id,
      type: "STATUS_CHANGE",
      note: "WON",
      createdByUserId: userId ?? null,
    });
    await this.activities.create({
      leadId: lead.id,
      type: "NOTE",
      note: "Contrato assinado — negócio fechado",
      createdByUserId: userId ?? null,
    });
  }

  /**
   * SANDBOX: gera um lead de teste a partir de um link de campanha (usa os UTMs
   * do link como atribuição), pra validar link + funil ponta a ponta sem tráfego
   * real. Marcado isTest → fora das métricas; pode ser apagado depois.
   */
  async createTestLead(
    campaignLinkId: string,
    userId?: string | null,
  ): Promise<Lead> {
    const link = await this.links.findById(campaignLinkId);
    if (!link) throw new ValidationError("Link de campanha não encontrado");
    const now = new Date();
    const touch = {
      utmSource: link.utmSource,
      utmMedium: link.utmMedium,
      utmCampaign: link.utmCampaign,
      utmTerm: link.utmTerm,
      utmContent: link.utmContent,
      referrer: "sandbox",
      landing: "/quero-alugar",
      touchAt: now,
    };
    const lead = await this.leads.create({
      name: `Lead de teste — ${link.label}`,
      phone: "21999990000",
      email: null,
      desiredModelId: null,
      desiredVehicle: "Sandbox",
      campaignLinkId: link.id,
      isTest: true,
      first: touch,
      last: touch,
      companyId: await this.companyId(),
    });
    await this.activities.create({
      leadId: lead.id,
      type: "NOTE",
      note: "Lead de teste gerado (sandbox)",
      createdByUserId: userId ?? null,
    });
    return lead;
  }

  /** Funnel + attribution summary for the CRM dashboard. */
  async funnel(): Promise<{
    byStatus: Record<LeadStatus, number>;
    bySource: LeadSourceStat[];
    lostReasons: { code: string; count: number }[];
    discarded: number;
  }> {
    const [byStatus, bySource, lostReasons, discarded] = await Promise.all([
      this.leads.countByStatus(),
      this.leads.statsBySource(),
      this.leads.lostReasonStats(),
      this.leads.countDiscarded(),
    ]);
    return { byStatus, bySource, lostReasons, discarded };
  }

  /**
   * "Descartar" in bulk: each OPEN lead becomes LOST with the discard reason
   * (INVALID or DUPLICATE) — same path as marking one lost, so the trail says
   * who and why, and nothing is deleted. Won/lost leads are skipped.
   */
  async discardLeads(
    ids: string[],
    reason: (typeof DISCARD_REASONS)[number],
    note: string | undefined,
    userId?: string | null,
  ): Promise<{ discarded: number; skipped: number }> {
    const leads = await this.leads.findByIds([...new Set(ids)]);
    let discarded = 0;
    for (const lead of leads) {
      if (isTerminalLeadStatus(lead.status)) continue;
      await this.markLost(lead.id, [reason], note, userId);
      discarded += 1;
    }
    return { discarded, skipped: ids.length - discarded };
  }
}
