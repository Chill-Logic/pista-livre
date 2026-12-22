import { randomBytes } from "node:crypto";
import { ValidationError } from "../shared/errors";
import type { CompanyRepository } from "../companies/company.repository";
import type { CrmService } from "../crm/crm.service";
import type { LeadTouch } from "../crm/lead.entity";
import type { PlanService } from "../plans/plan.service";
import type { Plan } from "../plans/plan.entity";
import type { CustomerService } from "../customers/customer.service";
import type { Customer } from "../customers/customer.entity";
import type { DocumentService } from "../documents/document.service";
import type { DocumentCategoryRepository } from "../document-categories/document-category.repository";
import {
  QUESTIONNAIRE_TTL_DAYS,
  isSessionExpired,
  type QuestionnaireDraft,
  type QuestionnaireSession,
} from "./questionnaire.entity";
import {
  preRegistrationSchema,
  qualificationSchema,
  registrationSchema,
  type QualificationInput,
  type RegistrationData,
  type RegistrationInput,
} from "./questionnaire.dto";
import type { QuestionnaireSessionRepository } from "./questionnaire.repository";

/** Arquivo enviado pelo cliente (CNH) — bytes já lidos pela apresentação. */
export interface UploadedFile {
  filename: string;
  contentType: string;
  body: Buffer;
}

export interface StartQuestionnaireInput {
  name: string;
  phone: string;
  email?: string | null;
  desiredModelId?: string | null;
  desiredVehicle?: string | null;
  campaignCode?: string | null;
  first: LeadTouch;
  last: LeadTouch;
  /** Which public form (for the trail when the same person comes back). */
  channel?: string;
}

/**
 * Dados do encerramento: o que o cliente manda pra locadora no WhatsApp. São
 * dados CRUS de propósito — preço e condições são formatados na apresentação
 * (o domínio não fala PT-BR de moeda).
 */
export interface QuestionnaireHandoff {
  customerName: string;
  companyName: string;
  /** Só dígitos com DDI; null = a empresa não configurou WhatsApp. */
  whatsappNumber: string | null;
  plan: Plan | null;
  desiredVehicle: string | null;
}

/** Resultado do envio do cadastro — a apresentação decide o que mostrar. */
export interface RegistrationResult {
  customerId: string;
  /** true quando o CPF já era cliente (não sobrescrevemos os dados dele). */
  alreadyExisted: boolean;
}

/**
 * Questionário público (fluxo NÃO logado) que sistematiza o roteiro de
 * prospecção: qualificação → planos → cadastro. Cada etapa avança a sessão
 * (token opaco) e deixa rastro no lead, de modo que o SDR acompanha pelo CRM
 * sem precisar copiar nada do WhatsApp.
 *
 * Nada aqui confia no cliente: o plano é revalidado, o valor mostrado vem do
 * banco e o cadastro passa pela MESMA validação do cadastro do staff.
 */
export class QuestionnaireService {
  constructor(
    private readonly sessions: QuestionnaireSessionRepository,
    private readonly crm: CrmService,
    private readonly plans: PlanService,
    private readonly customers: CustomerService,
    private readonly documents: DocumentService,
    private readonly documentCategories: DocumentCategoryRepository,
    private readonly companies: CompanyRepository,
  ) {}

  private async companyId(): Promise<string | null> {
    const company = await this.companies.getCurrent();
    return company?.id ?? null;
  }

  private expiry(): Date {
    return new Date(
      Date.now() + QUESTIONNAIRE_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
  }

  /** Token opaco e não adivinhável — é a única credencial do fluxo. */
  private newToken(): string {
    return randomBytes(24).toString("base64url");
  }

  // ---- Abertura da sessão ----

  /**
   * Link para um lead que JÁ existe (o SDR conversando no WhatsApp). Reusa a
   * sessão viva do lead — clicar de novo não invalida o link já enviado.
   */
  async createForLead(leadId: string): Promise<QuestionnaireSession> {
    const lead = await this.crm.getLead(leadId);
    const existing = await this.sessions.findLatestByLead(lead.id);
    // A session opened by a public form shows what a visitor typed, not the
    // lead — the team's link is always one of its own.
    if (existing && !existing.prefill && !existing.submittedAt && !isSessionExpired(existing)) {
      return existing;
    }
    return this.sessions.create({
      token: this.newToken(),
      leadId: lead.id,
      campaignLinkId: lead.campaignLinkId,
      expiresAt: this.expiry(),
      companyId: await this.companyId(),
    });
  }

  /** Sessão mais recente do lead — o link que o staff já mandou (ou null). */
  latestForLead(leadId: string): Promise<QuestionnaireSession | null> {
    return this.sessions.findLatestByLead(leadId);
  }

  /**
   * Entrada pública: o próprio interessado se identifica (nome/telefone) e
   * ganha uma sessão. Cria o lead com a atribuição da campanha, como a landing.
   */
  async startPublic(
    input: StartQuestionnaireInput,
  ): Promise<QuestionnaireSession> {
    const last = { ...input.last };
    let campaignLinkId: string | null = null;
    if (input.campaignCode) {
      const link = await this.crm.resolveLink(input.campaignCode);
      if (link) {
        campaignLinkId = link.id;
        last.utmSource = last.utmSource || link.utmSource;
        last.utmMedium = last.utmMedium || link.utmMedium;
        last.utmCampaign = last.utmCampaign || link.utmCampaign;
      }
    }

    // What this visitor typed — the ONLY contact the public page will show.
    const prefill = {
      name: input.name.trim(),
      phone: input.phone.trim(),
      email: input.email?.trim() || null,
    };

    // Same person filling the form again (closed the tab, lost the link):
    // continue the open lead instead of a duplicate — but in a NEW session that
    // shows only what was typed now. Handing back the lead's live session (or
    // its stored name/e-mail) let anyone who knew a first name + phone read
    // that person's data (probed on 2026-12-22). The return stays in the trail.
    const isTest = campaignLinkId ? await this.crm.isTestCampaign(campaignLinkId) : false;
    const existing = await this.crm.findOpenLeadByContact({
      name: input.name,
      phone: input.phone,
      email: input.email ?? null,
      isTest,
    });
    if (existing) {
      await this.crm.recordPublicReturn(existing.id, {
        name: input.name,
        phone: input.phone,
        email: input.email ?? null,
        desiredModelId: input.desiredModelId ?? null,
        desiredVehicle: input.desiredVehicle ?? null,
        last,
        channel: input.channel ?? "site",
      });
      const live = await this.sessions.findLatestByLead(existing.id);
      return this.sessions.create({
        token: this.newToken(),
        leadId: existing.id,
        campaignLinkId: campaignLinkId ?? live?.campaignLinkId ?? null,
        expiresAt: this.expiry(),
        companyId: await this.companyId(),
        prefill,
      });
    }

    const lead = await this.crm.createLead({
      name: input.name,
      phone: input.phone,
      email: input.email ?? null,
      desiredModelId: input.desiredModelId ?? null,
      desiredVehicle: input.desiredVehicle ?? null,
      campaignLinkId,
      first: input.first,
      last,
    });

    return this.sessions.create({
      token: this.newToken(),
      leadId: lead.id,
      campaignLinkId,
      expiresAt: this.expiry(),
      companyId: await this.companyId(),
      prefill,
    });
  }

  // ---- Etapas ----

  /**
   * Sessão viva por token. Inexistente e expirada dão a MESMA resposta: quem
   * está do outro lado é o público, e a mensagem técnica ("não encontrado") não
   * ajudaria ninguém além de quem estivesse chutando tokens.
   */
  async getSession(token: string): Promise<QuestionnaireSession> {
    const session = await this.sessions.findByToken(token ?? "");
    if (!session || isSessionExpired(session)) {
      throw new ValidationError(
        "Este link não está mais válido. Fale com a gente pra receber um novo.",
      );
    }
    return session;
  }

  /** Etapa 1 → grava a qualificação no lead e libera os planos. */
  async saveQualification(
    token: string,
    input: QualificationInput,
  ): Promise<QuestionnaireSession> {
    const session = await this.getSession(token);
    this.assertOpen(session);
    const data = qualificationSchema.parse(input);
    if (!session.leadId) throw new ValidationError("Sessão sem lead");

    await this.crm.saveQualification(session.leadId, {
      workApps: data.workApps.filter(Boolean),
      appsExperience: data.appsExperience,
      incomeType: data.incomeType,
      wantsOwnVehicle: data.wantsOwnVehicle,
    });

    return this.sessions.update(session.id, { step: "PLANS" });
  }

  /** Etapa 2 → registra o plano escolhido (revalidado no banco). */
  async choosePlan(
    token: string,
    planId: string,
  ): Promise<QuestionnaireSession> {
    const session = await this.getSession(token);
    this.assertOpen(session);
    const plan = await this.plans.getById(planId);
    if (!plan.active) throw new ValidationError("Este plano não está disponível");
    if (session.leadId) {
      await this.crm.setInterestedPlan(session.leadId, plan.id, plan.name);
    }
    return this.sessions.update(session.id, {
      planId: plan.id,
      step: "REGISTRATION",
    });
  }

  /**
   * Fecho do questionário: quem é o cliente, o que ele escolheu e para qual
   * número falar. Serve tanto ao redirect logo após o envio quanto ao botão da
   * tela final (mesma fonte, nenhuma mensagem divergente).
   */
  async handoff(token: string): Promise<QuestionnaireHandoff> {
    const session = await this.getSession(token);
    const [lead, company, plan] = await Promise.all([
      session.leadId ? this.crm.getLead(session.leadId).catch(() => null) : null,
      this.companies.getCurrent(),
      this.plans.findById(session.planId),
    ]);

    return {
      // O nome do cadastro vence o do lead: é o que ele declarou por último.
      customerName: session.draft?.name ?? lead?.name ?? "",
      companyName: company?.tradeName || "Pista Livre",
      whatsappNumber: company?.whatsapp ?? null,
      plan,
      desiredVehicle: lead?.desiredModelName ?? lead?.desiredVehicle ?? null,
    };
  }

  /** Planos ofertados hoje (o que a etapa 2 mostra). */
  listPlans(): Promise<Plan[]> {
    return this.plans.listActive();
  }

  /**
   * Etapa 3 → cria o cliente com os dados declarados e anexa a CNH.
   *
   * Mesmo CPF já cadastrado = a mesma pessoa voltando: reusamos o cliente e NÃO
   * sobrescrevemos o que o staff tem (o declarado fica no `draft` da sessão).
   * O Asaas NÃO é tocado aqui — quem sobe o cliente pro gateway é o staff, pra
   * que um link vazado não vire cadastro no meio de pagamento.
   */
  async submitRegistration(
    token: string,
    input: RegistrationInput,
    cnhFile?: UploadedFile | null,
  ): Promise<RegistrationResult> {
    const session = await this.getSession(token);
    this.assertOpen(session);
    const data = registrationSchema.parse(input);

    const lead = session.leadId ? await this.crm.getLead(session.leadId) : null;

    const existing = await this.customers.findByDocument(data.document);
    const customer = existing ?? (await this.createCustomer(data, lead?.isTest));

    // Congela o que ele declarou (cifrado no repositório) — vale como registro
    // mesmo quando o cliente já existia e os dados não foram sobrescritos.
    await this.sessions.update(session.id, {
      draft: toDraft(data),
      customerId: customer.id,
      step: "DONE",
      submittedAt: new Date(),
    });

    if (cnhFile) await this.attachCnh(customer.id, cnhFile);
    await this.saveCnhFields(customer.id, data);

    if (lead) {
      const notes = [
        "Cadastro enviado pelo questionário",
        cnhFile ? "CNH anexada" : null,
        existing ? "CPF já era cliente — dados não sobrescritos" : null,
      ].filter(Boolean);
      await this.crm.markDocumentsSubmitted(lead.id, notes.join(" · "));
      await this.crm.linkLeadToCustomer(lead.id, customer.id, null);
    }

    return { customerId: customer.id, alreadyExisted: Boolean(existing) };
  }

  private async createCustomer(
    data: RegistrationData,
    isTest?: boolean,
  ): Promise<Customer> {
    const customer = await this.customers.create({
      name: data.name,
      email: data.email,
      phone: data.phone,
      document: data.document,
      birthDate: data.birthDate,
      // O schema de cliente aceita os opcionais como texto/ausente; null vira
      // undefined ("não informado") em vez de estourar a validação.
      nationality: data.nationality ?? undefined,
      maritalStatus: data.maritalStatus ?? undefined,
      profession: data.profession ?? undefined,
      rg: data.rg ?? undefined,
      addressLine: data.addressLine ?? undefined,
      addressNumber: data.addressNumber ?? undefined,
      neighborhood: data.neighborhood ?? undefined,
      complement: data.complement ?? undefined,
      city: data.city ?? undefined,
      state: data.state ?? undefined,
      zip: data.zip ?? undefined,
    });
    // Lead de sandbox gera cliente de teste — senão o funil de teste sujaria a
    // base de clientes reais.
    if (isTest) await this.customers.setTest(customer.id, true);
    return customer;
  }

  /** CNH é opcional no questionário; só grava quando veio completa. */
  private async saveCnhFields(
    customerId: string,
    data: RegistrationData,
  ): Promise<void> {
    if (
      !data.driverLicense ||
      !data.driverLicenseIssuedAt ||
      !data.driverLicenseValidUntil
    ) {
      return;
    }
    await this.customers.updateCnh(customerId, {
      driverLicense: data.driverLicense,
      driverLicenseIssuedAt: new Date(data.driverLicenseIssuedAt),
      driverLicenseValidUntil: new Date(data.driverLicenseValidUntil),
    });
  }

  private attachCnh(customerId: string, file: UploadedFile): Promise<void> {
    return this.attachAs(customerId, "cnh", file);
  }

  /** A file the customer sent, under its category (slug from seed-config). */
  private async attachAs(
    customerId: string,
    categorySlug: string,
    file: UploadedFile,
  ): Promise<void> {
    const categories =
      await this.documentCategories.listByOwnerType("CUSTOMER");
    const category = categories.find((c) => c.slug === categorySlug) ?? null;
    await this.documents.attach({
      ownerType: "CUSTOMER",
      ownerId: customerId,
      categoryId: category?.id ?? null,
      filename: file.filename,
      contentType: file.contentType,
      body: file.body,
      uploadedByCustomerId: customerId,
    });
  }

  // ---- Pré-cadastro (/pre-cadastro) ----

  /**
   * Everything the contract needs, sent in ONE go by the customer: the data
   * (with address, marital status, profession and a valid CNH required) and
   * the files (CNH and proof of address required, others optional). Opens a
   * lead (so the team sees it in the CRM, with the campaign if any) and goes
   * through the SAME registration as the questionnaire: CPF already a
   * customer = reused, data not overwritten; the Asaas is never touched.
   * Validated BEFORE anything is created, so a mistake leaves no orphan lead.
   */
  async submitPreRegistration(
    start: Omit<StartQuestionnaireInput, "name" | "phone" | "email">,
    input: RegistrationInput,
    files: { cnh: UploadedFile; proofOfAddress: UploadedFile; others: UploadedFile[] },
    today: Date,
  ): Promise<RegistrationResult & { token: string }> {
    const data = preRegistrationSchema(today).parse(input);
    const session = await this.startPublic({
      channel: "pré-cadastro",
      ...start,
      name: data.name,
      phone: data.phone,
      email: data.email,
    });
    const result = await this.submitRegistration(session.token, input, files.cnh);
    await this.attachAs(result.customerId, "comprovante-de-residencia", files.proofOfAddress);
    for (const file of files.others) await this.attachAs(result.customerId, "outro", file);
    if (session.leadId) {
      await this.crm.addActivity(
        session.leadId,
        "NOTE",
        [
          "Pré-cadastro enviado pelo link /pre-cadastro.",
          `Documentos: CNH, comprovante de residência${files.others.length ? ` e mais ${files.others.length} arquivo(s)` : ""}.`,
          result.alreadyExisted
            ? "O CPF já era cliente: os dados do cadastro não foram sobrescritos (os documentos foram anexados)."
            : "Cliente criado com os dados do contrato.",
        ].join("\n"),
      );
    }
    return { ...result, token: session.token };
  }

  private assertOpen(session: QuestionnaireSession): void {
    if (session.submittedAt) {
      throw new ValidationError(
        "Este questionário já foi enviado. Nossa equipe vai falar com você.",
      );
    }
  }
}

function toDraft(data: RegistrationData): QuestionnaireDraft {
  return {
    name: data.name,
    email: data.email,
    phone: data.phone,
    document: data.document,
    birthDate: data.birthDate.toISOString().slice(0, 10),
    nationality: data.nationality,
    maritalStatus: data.maritalStatus,
    profession: data.profession,
    rg: data.rg,
    addressLine: data.addressLine,
    addressNumber: data.addressNumber,
    complement: data.complement,
    neighborhood: data.neighborhood,
    city: data.city,
    state: data.state,
    zip: data.zip,
    submittedAt: new Date().toISOString(),
  };
}
