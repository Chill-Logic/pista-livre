import { NotFoundError, ValidationError } from "../shared/errors";
import { contractFileName } from "../shared/document-name";
import type { TemplateRenderer } from "../ports/template-renderer.port";
import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import type { VariableSchemaProvider } from "../ports/variable-schema.port";
import type { RentalRepository } from "../rentals/rental.repository";
import type { CustomerRepository } from "../customers/customer.repository";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { DocumentService } from "../documents/document.service";
import type { DocumentCategoryRepository } from "../document-categories/document-category.repository";
import type { InspectionPolicyRepository } from "../inspections/inspection.repository";
import { isCnhValid } from "../customers/customer.entity";
import type { Contract, ContractTemplate } from "./contract.entity";
import type { ContractRepository } from "./contract.repository";
import type { ContractTemplateRepository } from "./contract-template.repository";
import type { CompanyVars } from "./company-vars";
import { CONTRACT_CATALOG } from "./contract-variables";
import {
  checkContractText,
  contractSummary,
  contractText,
  emptyFieldsIssue,
  emptyTemplateFields,
  type ContractIssue,
  type ContractReviewFacts,
  type ContractReviewItem,
} from "./contract-review";
import { describeCatalog, resolveVariables } from "./variable-catalog";
import type { VariableCatalogDto } from "./variable-catalog.types";
import type { DocumentVariableSource } from "./variable-source.port";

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
    /** Lessor data, resolved per call (DB company, env fallback). */
    private readonly getCompany: () => Promise<CompanyVars>,
    private readonly policy: InspectionPolicyRepository,
    private readonly schema: VariableSchemaProvider,
    private readonly varSource: DocumentVariableSource,
  ) {}

  /**
   * The review before generating or sending: the rental's main terms (what
   * was agreed) and where the text says otherwise (contract-review.ts).
   */
  async review(
    rentalId: string,
    html: string,
    options: {
      /** The template the body came from: enables the signature and empty-field checks. */
      templateId?: string | null;
      /** `html` already carries the signature block (a frozen contract). */
      withSignatures?: boolean;
    } = {},
  ): Promise<{ summary: ContractReviewItem[]; issues: ContractIssue[] }> {
    const rental = await this.rentals.findById(rentalId);
    if (!rental) throw new NotFoundError("Rental", rentalId);

    // The variables (names of the drivers, empty fields). A rental that can't
    // build them (CNH expired) still gets the text checks; generating is
    // blocked elsewhere with its own message.
    const variables = await this.buildVariables(rentalId).catch(() => null);
    const driverNames = (
      (variables?.additionalDrivers as { list?: { name?: string }[] } | undefined)?.list ?? []
    ).map((d) => String(d.name ?? ""));

    const template =
      options.templateId ? await this.templates.findById(options.templateId) : null;

    let fullHtml = html;
    let expectedSigners: number | undefined;
    if (options.withSignatures) {
      expectedSigners = 2 + driverNames.length;
    } else if (template && variables) {
      const { body } = splitAtSignatures(html);
      const signatures = this.mergeSignatures(template, variables);
      fullHtml = signatures ? `${body}\n${signatures}` : body;
      expectedSigners = 2 + driverNames.length;
    }

    const facts: ContractReviewFacts = {
      rate: rental.rate,
      ratePeriod: rental.ratePeriod,
      paymentMethod: rental.paymentMethod,
      rentBillingTiming: rental.rentBillingTiming,
      startDate: rental.startDate,
      endDate: rental.endDate,
      cautionTotal: rental.cautionTotal ?? null,
      customerName: rental.customer.name,
      vehicleLabel: `${rental.vehicle.plate} · ${rental.vehicle.brand} ${rental.vehicle.model}`,
      maintenanceRule: rental.maintenanceRule,
      partyNames: [rental.customer.name, ...driverNames],
      expectedSigners,
    };
    const issues = checkContractText(contractText(fullHtml), facts);

    // Required fields the template prints and the records left empty: one
    // issue that names them (it replaces the generic ", , ," one).
    if (template && variables) {
      const assembled = this.assemble(template, rental.cautionType);
      const fieldsIssue = emptyFieldsIssue(
        emptyTemplateFields(assembled, variables, this.fieldLabels()),
      );
      if (fieldsIssue) {
        const at = issues.findIndex((i) => i.code === "empty_field");
        if (at >= 0) issues.splice(at, 1);
        issues.push(fieldsIssue);
      }
    }

    return { summary: contractSummary(facts), issues };
  }

  /** The review of a contract already generated (its frozen text), found by its PDF. */
  async reviewDocument(rentalId: string, documentId: string) {
    const contract = await this.contracts.findByDocumentId(documentId);
    if (!contract || contract.rentalId !== rentalId) throw new NotFoundError("Contract", documentId);
    return this.review(rentalId, contract.renderedHtml, {
      templateId: contract.templateId,
      withSignatures: true,
    });
  }

  /**
   * What blocks a generated contract from going to signature: the review of
   * its frozen text. Empty = may go. A document that is not a contract = [].
   */
  async blockersForDocument(documentId: string): Promise<string[]> {
    const contract = await this.contracts.findByDocumentId(documentId);
    if (!contract) return [];
    const { issues } = await this.reviewDocument(contract.rentalId, documentId);
    return issues.map((issue) => issue.message);
  }

  /** Labels of the catalog's variables, for messages ("Estado civil"). */
  private fieldLabels() {
    const catalog = this.describeVariables();
    const variables = catalog.groups.flatMap((g) => g.variables);
    const drivers = variables.find((v) => v.key === "additionalDrivers.list")?.itemFields ?? [];
    return {
      field: (path: string) => variables.find((v) => v.key === path)?.label ?? path,
      item: (field: string) => drivers.find((v) => v.key === field)?.label ?? field,
    };
  }

  /** Base body with the caução variant clause in its slot. */
  private assemble(template: ContractTemplate, cautionType: string | null | undefined): string {
    const clause = cautionType ? (template.caucaoClauses[cautionType] ?? "") : "";
    return template.bodyHtml.split(SLOT).join(clause);
  }

  listByRental(rentalId: string): Promise<Contract[]> {
    return this.contracts.findByRentalId(rentalId);
  }

  async getById(id: string): Promise<Contract> {
    const contract = await this.contracts.findById(id);
    if (!contract) throw new NotFoundError("Contract", id);
    return contract;
  }

  /** The variable catalog for the editor (single source of truth, see catalog). */
  describeVariables(): VariableCatalogDto {
    return describeCatalog(CONTRACT_CATALOG, this.schema);
  }

  /**
   * Builds the variables object used to merge a contract for a rental. Both the
   * values and the editor's picker come from CONTRACT_CATALOG, so what the user
   * can insert is exactly what resolves here.
   */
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

    // Condutores adicionais: mesma trava da CNH (decisão do dono: para nós só
    // importa a CNH válida).
    const driverCustomers = rental.additionalDrivers.length
      ? await this.customers.findByIds(rental.additionalDrivers.map((d) => d.customerId))
      : [];
    const drivers = rental.additionalDrivers.flatMap((driver) => {
      const found = driverCustomers.find((c) => c.id === driver.customerId);
      return found ? [{ driver, customer: found }] : [];
    });
    const expired = drivers.filter((d) => !isCnhValid(d.customer)).map((d) => d.customer.name);
    if (expired.length) {
      throw new ValidationError(
        `Cadastre uma CNH válida do condutor adicional antes de gerar o contrato: ${expired.join(", ")}.`,
      );
    }

    const [policy, company, rows] = await Promise.all([
      this.policy.get(),
      this.getCompany(),
      this.varSource.contractRows(rentalId),
    ]);

    return resolveVariables(CONTRACT_CATALOG, this.schema, {
      rental,
      customer,
      vehicle,
      policy,
      company,
      rows,
      drivers,
    });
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

    const assembled = this.assemble(template, rental.cautionType);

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
    /** Who generates; they confirmed the review ("revisei os termos"). */
    byUserId?: string | null;
  }): Promise<Contract> {
    const body = input.editedHtml.trim();
    if (!body) throw new ValidationError("O conteúdo do contrato está vazio");

    const template = await this.templates.findById(input.templateId);
    const variables = await this.buildVariables(input.rentalId);

    // Re-attach the authoritative signature block (server-derived, never edited).
    const signaturesHtml = this.mergeSignatures(template, variables);
    const html = signaturesHtml ? `${body}\n${signaturesHtml}` : body;

    // The review BLOCKS: a contract with a problem the review finds is never
    // generated (LOC-ELEDGQ6M went out with "[a preencher]", signatures twice
    // and the oil on the wrong party). Recomputed here, never taken from the screen.
    const { issues } = await this.review(input.rentalId, html, {
      templateId: input.templateId,
      withSignatures: true,
    });
    if (issues.length) {
      throw new ValidationError(
        `Corrija antes de gerar o contrato: ${issues.map((i) => i.message).join(" ")}`,
      );
    }

    const pdf = await this.htmlPdf.fromHtml(html, { title: "Contrato" });

    const rentalCategories = await this.docCategories.listByOwnerType("RENTAL");
    const category =
      rentalCategories.find((c) => c.slug === "contrato-de-locacao") ??
      rentalCategories.find((c) => c.slug === "contrato");

    const rental = await this.rentals.findById(input.rentalId);
    const document = await this.documents.attach({
      ownerType: "RENTAL",
      ownerId: input.rentalId,
      categoryId: category?.id ?? null,
      filename: contractFileName({
        rentalCode: rental?.code ?? "",
        customerName: rental?.customer.name ?? "",
        customerDocument: rental?.customer.document,
      }),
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
      generatedByUserId: input.byUserId ?? null,
      reviewedByUserId: input.byUserId ?? null,
      reviewedAt: input.byUserId ? new Date() : null,
      reviewWarnings: issues.map((issue) => issue.message),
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
