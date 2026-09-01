import { NotFoundError, ValidationError } from "../shared/errors";
import type { TemplateRenderer } from "../ports/template-renderer.port";
import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import type { RentalRepository } from "../rentals/rental.repository";
import type { CustomerRepository } from "../customers/customer.repository";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { DocumentService } from "../documents/document.service";
import type { DocumentCategoryRepository } from "../document-categories/document-category.repository";
import type { InspectionPolicyRepository } from "../inspections/inspection.repository";
import { DEFAULT_NATIONALITY, isCnhValid } from "../customers/customer.entity";
import type { Contract, ContractTemplate } from "./contract.entity";
import type { ContractRepository } from "./contract.repository";
import type { ContractTemplateRepository } from "./contract-template.repository";

const SLOT = "{{{caucaoClause}}}";

// The signature block is authoritative and must never pass through the editor
// (TipTap drops the `<div class="signatures">` wrapper → signatures stack). We
// split it off the merged HTML and re-attach it at render time (server-side).
const SIGNATURES_RE = /<div\s+class\s*=\s*["']signatures["']/i;
function splitAtSignatures(html: string): { body: string; signatures: string } {
  const m = SIGNATURES_RE.exec(html);
  if (!m) return { body: html, signatures: "" };
  return { body: html.slice(0, m.index), signatures: html.slice(m.index) };
}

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
// Calendar dates (startDate, due dates, CNH validity) are stored at midnight
// UTC and carry no time-of-day → format in UTC so the day never shifts.
const dShort = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
// dLong renders only "now" (signature place/date) → use Brasília wall clock.
const dLong = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});

const WEEKDAYS = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
];
const PAYMENT_METHODS: Record<string, string> = {
  PIX: "PIX",
  BOLETO: "boleto",
  CREDIT_CARD: "cartão de crédito",
};

const RENT_BILLING_TIMINGS: Record<string, string> = {
  CYCLE_START: "no início de cada ciclo (pré-pago)",
  CYCLE_END: "ao final de cada ciclo (pós-pago)",
};

function money(v: number | null | undefined): string {
  return v == null ? "" : brl.format(v);
}
function short(d: Date | string | null | undefined): string {
  if (!d) return "";
  return dShort.format(new Date(d));
}

/**
 * Contract generation. Builds the variables from the rental's aggregates,
 * assembles the base body with the caução variant clause, merges it, and (on
 * finalize) renders a PDF snapshot stored as a Document(RENTAL).
 */
export class ContractService {
  constructor(
    private readonly contracts: ContractRepository,
    private readonly templates: ContractTemplateRepository,
    private readonly rentals: RentalRepository,
    private readonly customers: CustomerRepository,
    private readonly vehicles: VehicleRepository,
    private readonly documents: DocumentService,
    private readonly docCategories: DocumentCategoryRepository,
    private readonly renderer: TemplateRenderer,
    private readonly htmlPdf: HtmlPdfRenderer,
    private readonly company: Company,
    private readonly policy: InspectionPolicyRepository,
  ) {}

  listByRental(rentalId: string): Promise<Contract[]> {
    return this.contracts.findByRentalId(rentalId);
  }

  async getById(id: string): Promise<Contract> {
    const contract = await this.contracts.findById(id);
    if (!contract) throw new NotFoundError("Contract", id);
    return contract;
  }

  /** Builds the variables object used to merge a contract for a rental. */
  private async buildVariables(
    rentalId: string,
  ): Promise<Record<string, unknown>> {
    const rental = await this.rentals.findById(rentalId);
    if (!rental) throw new NotFoundError("Rental", rentalId);

    const customer = await this.customers.findById(rental.customer.id);
    const vehicle = await this.vehicles.findById(rental.vehicle.id);
    if (!customer || !vehicle) {
      throw new ValidationError("Cliente ou veículo da locação não encontrado");
    }
    // Hard block: a contract can only be generated with a valid CNH on file.
    if (!isCnhValid(customer)) {
      throw new ValidationError(
        "Cadastre uma CNH válida do cliente antes de gerar o contrato.",
      );
    }

    const address = [
      customer.addressLine,
      customer.addressNumber ? `nº ${customer.addressNumber}` : null,
      customer.complement,
      customer.neighborhood,
    ]
      .filter(Boolean)
      .join(", ");

    const policy = await this.policy.get();

    const installments = (rental.cautionInstallments ?? []).map((it) => ({
      label: it.label,
      amount: money(it.amount),
      dueDate: short(it.dueDate),
      description: it.description ?? "",
    }));

    return {
      customer: {
        name: customer.name,
        nationality: customer.nationality ?? DEFAULT_NATIONALITY,
        maritalStatus: customer.maritalStatus ?? "",
        profession: customer.profession ?? "",
        rg: customer.rg ?? "",
        cpf: customer.document,
        cnh: customer.driverLicense ?? "",
        cnhIssuedAt: short(customer.driverLicenseIssuedAt),
        cnhValidUntil: short(customer.driverLicenseValidUntil),
        address,
        city: customer.city ?? "",
        state: customer.state ?? "",
        zip: customer.zip ?? "",
        phone: customer.phone,
        email: customer.email,
      },
      vehicle: {
        brandModel: `${vehicle.brand.name} ${vehicle.model.name}`,
        year: String(vehicle.year),
        color: vehicle.color ?? "",
        plate: vehicle.plate,
        renavam: vehicle.renavam,
        chassis: vehicle.chassis,
      },
      rental: {
        startDate: short(rental.startDate),
        weeklyRate: money(rental.rate),
        paymentDayName:
          rental.paymentWeekday != null
            ? WEEKDAYS[rental.paymentWeekday]
            : "",
        paymentMethod: rental.paymentMethod
          ? (PAYMENT_METHODS[rental.paymentMethod] ?? rental.paymentMethod)
          : "",
        billingTiming:
          RENT_BILLING_TIMINGS[rental.rentBillingTiming] ??
          rental.rentBillingTiming,
        signaturePlaceDate: `${this.company.city}, ${dLong.format(new Date())}`,
      },
      caution: {
        total: money(rental.cautionTotal),
        weeklyInstallment: money(rental.cautionInstallmentValue),
        weekday:
          rental.cautionWeekday != null ? WEEKDAYS[rental.cautionWeekday] : "",
        installments,
        installmentCount: installments.length,
        firstInstallmentAmount: installments[0]?.amount ?? "",
        lastDueDate: installments.at(-1)?.dueDate ?? "",
      },
      company: {
        legalName: this.company.legalName,
        cnpj: this.company.cnpj,
        address: this.company.address,
        zip: this.company.zip,
        representative: this.company.representative,
        city: this.company.city,
      },
      policy: {
        fullEveryDays: String(policy.fullEveryDays),
        kmEveryDays: String(policy.kmEveryDays),
        kmEveryKm: String(policy.kmEveryKm),
      },
    };
  }

  /**
   * Assembles base + caução variant and merges. Returns the editable BODY (the
   * signatures are split off — they're fixed and re-attached only at render).
   */
  async buildDraft(
    rentalId: string,
    templateId: string,
  ): Promise<{ html: string; template: ContractTemplate }> {
    const template = await this.templates.findById(templateId);
    if (!template) throw new NotFoundError("ContractTemplate", templateId);

    const rental = await this.rentals.findById(rentalId);
    if (!rental) throw new NotFoundError("Rental", rentalId);

    const clause = rental.cautionType
      ? (template.caucaoClauses[rental.cautionType] ?? "")
      : "";
    const assembled = template.bodyHtml.split(SLOT).join(clause);

    const variables = await this.buildVariables(rentalId);
    const merged = this.renderer.merge(assembled, variables);
    const { body } = splitAtSignatures(merged);

    return { html: body, template };
  }

  /** Renders the fixed signature block for a template (empty if none). */
  private mergeSignatures(
    template: ContractTemplate | null,
    variables: Record<string, unknown>,
  ): string {
    if (!template) return "";
    const { signatures } = splitAtSignatures(template.bodyHtml);
    if (!signatures) return "";
    return this.renderer
      .merge(signatures, variables)
      .replace(/<\/(article|body|html)>\s*$/gi, "")
      .trim();
  }

  /**
   * Renders the edited BODY + the authoritative signature block to PDF bytes
   * WITHOUT persisting anything — the preview before the contract is frozen. The
   * signatures are re-derived server-side (never trusted from the client).
   */
  async renderPreview(input: {
    rentalId: string;
    templateId: string;
    bodyHtml: string;
  }): Promise<Buffer> {
    const body = input.bodyHtml.trim();
    if (!body) throw new ValidationError("O conteúdo do contrato está vazio");
    const template = await this.templates.findById(input.templateId);
    const variables = await this.buildVariables(input.rentalId);
    const signaturesHtml = this.mergeSignatures(template, variables);
    const fullHtml = signaturesHtml ? `${body}\n${signaturesHtml}` : body;
    return this.htmlPdf.fromHtml(fullHtml, { title: "Contrato (prévia)" });
  }

  /**
   * Persists a contract: snapshots the (possibly edited) HTML + variables,
   * renders a PDF, stores it as a Document(RENTAL), and records the Contract.
   */
  async finalize(input: {
    rentalId: string;
    templateId: string;
    editedHtml: string;
  }): Promise<Contract> {
    const body = input.editedHtml.trim();
    if (!body) throw new ValidationError("O conteúdo do contrato está vazio");

    const template = await this.templates.findById(input.templateId);
    const variables = await this.buildVariables(input.rentalId);

    // Re-attach the authoritative signature block (server-derived, never edited).
    const signaturesHtml = this.mergeSignatures(template, variables);
    const html = signaturesHtml ? `${body}\n${signaturesHtml}` : body;

    const pdf = await this.htmlPdf.fromHtml(html, { title: "Contrato" });

    const category = (
      await this.docCategories.listByOwnerType("RENTAL")
    ).find((c) => c.slug === "contrato");

    const stamp = new Date().toISOString().slice(0, 10);
    const document = await this.documents.attach({
      ownerType: "RENTAL",
      ownerId: input.rentalId,
      categoryId: category?.id ?? null,
      filename: `contrato-${stamp}.pdf`,
      contentType: "application/pdf",
      body: pdf,
    });

    return this.contracts.create({
      rentalId: input.rentalId,
      templateId: template?.id ?? null,
      templateVersion: template?.version ?? 0,
      renderedHtml: html,
      variables,
      documentId: document.id,
      status: "DRAFT",
    });
  }

  async delete(id: string): Promise<void> {
    const contract = await this.getById(id);
    if (contract.documentId) {
      // Remove the generated PDF too (best-effort).
      try {
        await this.documents.delete(contract.documentId);
      } catch {
        // document may already be gone
      }
    }
    await this.contracts.delete(id);
  }
}
