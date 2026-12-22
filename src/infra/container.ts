import { AdditionalDriverService } from "@/core/rentals/additional-drivers";
import { ChargeDiscountService } from "@/core/payments/charge-discount";
import { DEFAULT_FINE_PERCENT } from "@/core/payments/payment.entity";
import { PrismaChargeDiscountRepository } from "@/infra/repositories/prisma-charge-discount.repository";
import { AsaasNotificationTemplates } from "@/infra/payments/asaas-notification-templates";
import { templatePeriodFor } from "@/core/payments/notification-template";
import { AsaasCustomerAutolink } from "@/infra/payments/asaas-customer-autolink";
import { VehicleService } from "@/core/vehicles/vehicle.service";
import { VehicleDocumentService } from "@/core/vehicles/vehicle-document.service";
import { CompanyService } from "@/core/companies/company.service";
import { IntegrationService } from "@/core/integrations/integration.service";
import { WhatsAppService } from "@/core/whatsapp/whatsapp.service";
import { HttpWhatsAppBridge } from "@/infra/whatsapp/http-whatsapp-bridge";
import { CrmService } from "@/core/crm/crm.service";
import { PlanService } from "@/core/plans/plan.service";
import { CatalogService } from "@/core/catalog/catalog.service";
import { LandingService } from "@/core/landing/landing.service";
import { QuestionnaireService } from "@/core/questionnaire/questionnaire.service";
import { CustomerService } from "@/core/customers/customer.service";
import { RentalService } from "@/core/rentals/rental.service";
import { ContractTemplateService } from "@/core/contracts/contract-template.service";
import { ContractService } from "@/core/contracts/contract.service";
import { ProposalTemplateService } from "@/core/proposals/proposal-template.service";
import { ProposalService } from "@/core/proposals/proposal.service";
import { ContractSigningService } from "@/core/contracts/contract-signing.service";
import { PrismaProposalTemplateRepository } from "./repositories/prisma-proposal-template.repository";
import { PrismaProposalRepository } from "./repositories/prisma-proposal.repository";
import { pickLatestMileage } from "@/lib/maintenance-view";
import { transactionTypeLabel } from "@/lib/labels";
import { PrismaStatementRepository } from "./repositories/prisma-statement.repository";
import { ExcelJsSpreadsheet } from "./spreadsheet/exceljs-spreadsheet.adapter";
import type { EmittedPix } from "@/core/statements/statement.entity";
import {
  InspectionRequirementService,
  InspectionService,
  InspectionPolicyService,
} from "@/core/inspections/inspection.service";
import { MaintenanceService } from "@/core/maintenances/maintenance.service";
import { MaintenanceRequestService } from "@/core/maintenance-requests/maintenance-request.service";
import { SupplierService } from "@/core/suppliers/supplier.service";
import { PaymentCardService } from "@/core/payment-cards/payment-card.service";
import { NoteService } from "@/core/notes/note.service";
import { FfmpegAudioTranscoder } from "./audio/ffmpeg-audio-transcoder";
import { ExchangeRateService } from "@/core/exchange-rates/exchange-rate.service";
import { PartnerService } from "@/core/partners/partner.service";
import { PartnerContractDocumentService } from "@/core/partners/partner-contract-document.service";
import { PartnerProposalService } from "@/core/partners/partner-proposal.service";
import { PrismaPartnerRepository } from "./repositories/prisma-partner.repository";
import { AnalyticsService } from "@/core/analytics/analytics.service";
import { ProjectionReportService } from "@/core/projections/projection-report.service";
import { RentStatementReportService } from "@/core/rentals/rent-statement-report.service";
import { RentReceiptService } from "@/core/rentals/rent-receipt.service";
import { CustomerDebtService } from "@/core/customer-debts/customer-debt.service";
import { PrismaCustomerDebtRepository } from "@/infra/repositories/prisma-customer-debt.repository";
import { PrismaRentReceiptRepository } from "@/infra/repositories/prisma-rent-receipt.repository";
import { BirthdayService } from "@/core/birthdays/birthday.service";
import { VehicleTypeService } from "@/core/vehicle-types/vehicle-type.service";
import { CategoryService } from "@/core/categories/category.service";
import { BrandService } from "@/core/brands/brand.service";
import { ModelService } from "@/core/models/model.service";
import { DocumentService } from "@/core/documents/document.service";
import { DocumentCategoryService } from "@/core/document-categories/document-category.service";
import { WebhookService } from "@/core/webhooks/webhook.service";
import { PaymentService } from "@/core/payments/payment.service";
import { BillingService } from "@/core/payments/billing.service";
import { ReimbursementService } from "@/core/reimbursements/reimbursement.service";
import { TransferService } from "@/core/transfers/transfer.service";
import { DebtService } from "@/core/debts/debt.service";
import { ExpenseService } from "@/core/expenses/expense.service";
import { StatementService } from "@/core/statements/statement.service";
import { PaymentLinkService } from "@/core/payment-links/payment-link.service";
import { PrismaPaymentLinkRepository } from "./repositories/prisma-payment-link.repository";
import { PrismaCardFeeConfigRepository } from "./repositories/prisma-card-fee-config.repository";
import { WalletService } from "@/core/wallet/wallet.service";
import { UserService } from "@/core/users/user.service";
import { SignatureRequestService } from "@/core/signatures/signature-request.service";
import { PrismaSignatureRequestRepository } from "./repositories/prisma-signature-request.repository";
import type { EventBus } from "@/core/ports/event-bus.port";
import type { FileStorage } from "@/core/ports/storage.port";
import type { PdfGenerator } from "@/core/ports/pdf-generator.port";
import type { PaymentGateway } from "@/core/ports/payment-gateway.port";
import type { PaymentReadPort } from "@/core/ports/payment-read.port";
import type {
  SignatureProvider,
  SignatureReadPort,
} from "@/core/ports/signature-provider.port";
import type { BankProvider } from "@/core/ports/bank-provider.port";
import type { BankReadPort } from "@/core/ports/bank-read.port";
import type { VehicleRepository } from "@/core/vehicles/vehicle.repository";
import type { CustomerRepository } from "@/core/customers/customer.repository";
import type { RentalRepository } from "@/core/rentals/rental.repository";
import type { ContractTemplateRepository } from "@/core/contracts/contract-template.repository";
import type { ContractRepository } from "@/core/contracts/contract.repository";
import type { TemplateRenderer } from "@/core/ports/template-renderer.port";
import type { HtmlPdfRenderer } from "@/core/ports/html-pdf.port";
import type {
  InspectionRepository,
  InspectionRequirementRepository,
  InspectionPolicyRepository,
} from "@/core/inspections/inspection.repository";
import type { MaintenanceRepository } from "@/core/maintenances/maintenance.repository";
import type { SupplierRepository } from "@/core/suppliers/supplier.repository";
import type { VehicleTypeRepository } from "@/core/vehicle-types/vehicle-type.repository";
import type { CategoryRepository } from "@/core/categories/category.repository";
import type { BrandRepository } from "@/core/brands/brand.repository";
import type { ModelRepository } from "@/core/models/model.repository";
import type { DocumentRepository } from "@/core/documents/document.repository";
import type { DocumentCategoryRepository } from "@/core/document-categories/document-category.repository";
import type { WebhookRepository } from "@/core/webhooks/webhook.repository";
import type { PaymentRepository } from "@/core/payments/payment.repository";
import type { ReimbursementRepository } from "@/core/reimbursements/reimbursement.repository";
import type { UserRepository } from "@/core/users/user.repository";
import type { PasswordHasher } from "@/core/ports/password-hasher.port";

import { env } from "./config/env";
import { NotificationService } from "@/core/notifications/notification.service";
import { paymentAmounts } from "@/core/payments/payment.entity";
import { PrismaNotificationRepository } from "./repositories/prisma-notification.repository";
import { WebPushSender } from "./notifications/web-push.sender";
import { NotificationRouter } from "./notifications/notification-router";
import { prisma } from "./db/prisma";
import { PrismaVehicleRepository } from "./repositories/prisma-vehicle.repository";
import { PrismaCompanyRepository } from "./repositories/prisma-company.repository";
import { PrismaIntegrationRepository } from "./repositories/prisma-integration.repository";
import { PrismaCampaignLinkRepository } from "./repositories/prisma-campaign-link.repository";
import { PrismaLeadRepository } from "./repositories/prisma-lead.repository";
import { PrismaLeadSignalRepository } from "./repositories/prisma-lead-signal.repository";
import { MmdbNetworkLookup } from "./geoip/mmdb-network-lookup";
import { LeadSignalService } from "@/core/crm/lead-signal.service";
import { PublicBlockService } from "@/core/crm/public-block.service";
import { PrismaPublicBlockRepository } from "./repositories/prisma-public-block.repository";
import { PrismaLeadActivityRepository } from "./repositories/prisma-lead-activity.repository";
import { PrismaPlanRepository } from "./repositories/prisma-plan.repository";
import { PrismaCatalogRepository } from "./repositories/prisma-catalog.repository";
import { PrismaLandingRepository } from "./repositories/prisma-landing.repository";
import { PrismaQuestionnaireSessionRepository } from "./repositories/prisma-questionnaire.repository";
import { PrismaCustomerRepository } from "./repositories/prisma-customer.repository";
import { PrismaRentalRepository } from "./repositories/prisma-rental.repository";
import { PrismaContractTemplateRepository } from "./repositories/prisma-contract-template.repository";
import { PrismaContractRepository } from "./repositories/prisma-contract.repository";
import {
  PrismaInspectionRequirementRepository,
  PrismaInspectionRepository,
  PrismaInspectionPolicyRepository,
} from "./repositories/prisma-inspection.repository";
import { PrismaMaintenanceRepository } from "./repositories/prisma-maintenance.repository";
import { PrismaMaintenanceRequestRepository } from "./repositories/prisma-maintenance-request.repository";
import { PrismaSupplierRepository } from "./repositories/prisma-supplier.repository";
import { PrismaExpenseRepository } from "./repositories/prisma-expense.repository";
import { PrismaPaymentCardRepository } from "./repositories/prisma-payment-card.repository";
import { PrismaNoteRepository } from "./repositories/prisma-note.repository";
import { PrismaExchangeRateRepository } from "./repositories/prisma-exchange-rate.repository";
import {
  AwesomeApiProvider,
  BcbPtaxProvider,
  FallbackExchangeRateProvider,
} from "./fx/exchange-rate-providers";
import { HandlebarsRenderer } from "./templates/handlebars-renderer.adapter";
import { PuppeteerHtmlPdf } from "./pdf/puppeteer-html-pdf.adapter";
import { LlmContractAssistant, sanitizeContractHtml } from "./ai/llm-contract-assistant.adapter";
import { PrismaContractDraftRepository } from "./repositories/prisma-contract-draft.repository";
import { ContractDraftService } from "@/core/contract-drafts/contract-draft.service";
import { isCnhValid } from "@/core/customers/customer.entity";
import { ConflictError, NotFoundError, ValidationError } from "@/core/shared/errors";
import { AnthropicVehicleDocumentReader } from "./ai/anthropic-vehicle-document-reader";
import { AnthropicCustomerDocumentReader } from "./ai/anthropic-customer-document-reader";
import { CustomerDocumentService } from "@/core/customers/customer-document.service";
import { AiUsageService } from "@/core/ai-usage/ai-usage.service";
import { AiPermissionService } from "@/core/ai-tools/ai-permission.service";
import { PrismaAiPermissionRepository } from "./repositories/prisma-ai-permission.repository";
import { OAuthService } from "@/core/oauth/oauth.service";
import { PrismaOAuthRepository } from "./repositories/prisma-oauth.repository";
import { aiToolInfos } from "@/lib/ai-tools/catalog";
import { PrismaAiUsageRepository } from "./repositories/prisma-ai-usage.repository";
import { AI_PROVIDERS, type AiConfig, type AiProvider } from "./ai/llm-client";
import type { ContractAssistant } from "@/core/ports/contract-assistant.port";
import { COMPANY } from "./config/company";
import { toCompanyVars } from "@/core/contracts/company-vars";
import type { VariableSchemaProvider } from "@/core/ports/variable-schema.port";
import type { DocumentVariableSource } from "@/core/contracts/variable-source.port";
import { PrismaVariableSchema } from "./templates/prisma-variable-schema.adapter";
import { PrismaVariableSource } from "./repositories/prisma-variable-source.repository";
import { PrismaVehicleTypeRepository } from "./repositories/prisma-vehicle-type.repository";
import { PrismaCategoryRepository } from "./repositories/prisma-category.repository";
import { PrismaBrandRepository } from "./repositories/prisma-brand.repository";
import { PrismaModelRepository } from "./repositories/prisma-model.repository";
import { PrismaDocumentRepository } from "./repositories/prisma-document.repository";
import { PrismaDocumentCategoryRepository } from "./repositories/prisma-document-category.repository";
import { PrismaWebhookRepository } from "./repositories/prisma-webhook.repository";
import { PrismaPaymentRepository } from "./repositories/prisma-payment.repository";
import { PrismaReimbursementRepository } from "./repositories/prisma-reimbursement.repository";
import { PrismaTransferRepository } from "./repositories/prisma-transfer.repository";
import { PrismaDebtRepository } from "./repositories/prisma-debt.repository";
import { PrismaWalletMethodRepository } from "./repositories/prisma-wallet-method.repository";
import { PrismaUserRepository } from "./repositories/prisma-user.repository";
import { BcryptHasher } from "./security/bcrypt-hasher";
import { LocalFileStorage } from "./storage/local-storage.adapter";
import { S3FileStorage } from "./storage/s3-storage.adapter";
import { PdfLibGenerator } from "./pdf/pdf-lib.adapter";
import { SocketEventBus } from "./events/socket-event-bus.adapter";
import { fieldCipher } from "./crypto/field-cipher";
import { ReconciliationService } from "@/core/reconciliation/reconciliation.service";
import { SearchIndexService } from "@/core/search/search-index.service";
import {
  PrismaBankLinks,
  PrismaReconciliationData,
  PrismaReconciliationDismissals,
} from "./reconciliation/prisma-reconciliation";
import { SearchService } from "@/core/search/search.service";
import { findGuideSections, renderGuide } from "@/lib/ai-tools/system-guide";
import { DocumentTextExtractor } from "./search/document-text-extractor";
import { PrismaSearchIndexStore } from "./search/prisma-search-index.store";
import { PrismaSearchSource } from "./search/prisma-search-source";
import { getSocketServer } from "./events/socket-registry";
import { AsaasGateway } from "./payments/asaas.gateway";
import { ClicksignProvider } from "./signatures/clicksign.provider";
import { InterBankProvider } from "./banking/inter.provider";
import { RoutingTransferGateway } from "./payments/routing-transfer-gateway";
import type { TransferGateway } from "@/core/ports/transfer-gateway.port";

/**
 * Composition root. This is the ONLY place that knows about concrete adapters;
 * everything else depends on ports. Swapping storage, payment provider, etc. is
 * a one-line change here. Built once and memoized across the process.
 */
export interface Container {
  vehicles: VehicleService;
  /** "Preencher pelo documento": the CRLV read by the AI, checked. */
  vehicleDocuments: VehicleDocumentService;
  /** "Preencher pelo documento" in the customer form: CNH, RG, comprovante. */
  customerDocuments: CustomerDocumentService;
  company: CompanyService;
  integrations: IntegrationService;
  crm: CrmService;
  /** Sinais dos formulários públicos + nota de qualidade do lead. */
  leadSignals: LeadSignalService;
  /** Bloqueio de IP/navegador nos formulários públicos. */
  publicBlocks: PublicBlockService;
  plans: PlanService;
  catalog: CatalogService;
  landing: LandingService;
  questionnaire: QuestionnaireService;
  customers: CustomerService;
  rentals: RentalService;
  /** Condutores adicionais (devedores solidários) da locação. */
  additionalDrivers: AdditionalDriverService;
  contractTemplates: ContractTemplateService;
  contracts: ContractService;
  /** The contract text under review (editor + chat + MCP on the same text). */
  contractDrafts: ContractDraftService;
  contractAssistant: ContractAssistant;
  proposalTemplates: ProposalTemplateService;
  proposals: ProposalService;
  inspectionRequirements: InspectionRequirementService;
  inspections: InspectionService;
  inspectionPolicy: InspectionPolicyService;
  maintenances: MaintenanceService;
  /** "Pedidos de manutenção": what someone saw the vehicle needs (not done yet). */
  maintenanceRequests: MaintenanceRequestService;
  suppliers: SupplierService;
  /** Cards the company pays bills with (holder + foreign surcharge). */
  paymentCards: PaymentCardService;
  /** Today's USD/EUR rates (BCB PTAX, AwesomeAPI as backup), kept in the DB. */
  exchangeRates: ExchangeRateService;
  partners: PartnerService;
  partnerDocuments: PartnerContractDocumentService;
  partnerProposals: PartnerProposalService;
  analytics: AnalyticsService;
  birthdays: BirthdayService;
  vehicleTypes: VehicleTypeService;
  categories: CategoryService;
  brands: BrandService;
  models: ModelService;
  documents: DocumentService;
  notes: NoteService;
  documentCategories: DocumentCategoryService;
  users: UserService;
  webhooks: WebhookService;
  payments: PaymentService;
  billing: BillingService;
  chargeDiscounts: ChargeDiscountService;
  reimbursements: ReimbursementService;
  transfers: TransferService;
  debts: DebtService;
  expenses: ExpenseService;
  aiUsage: AiUsageService;
  /** Who may call which AI tool (chat + MCP) and the full AI audit log. */
  aiPermissions: AiPermissionService;
  /** OAuth 2.1 authorization server of the MCP (apps, consents, tokens). */
  oauth: OAuthService;
  /** Integrações › WhatsApp: the Livrinho in a WhatsApp group (through the bridge). */
  whatsapp: WhatsAppService;
  /** Provider/model/key of the AI integration (null = off). */
  resolveAiConfig: () => Promise<AiConfig | null>;
  statements: StatementService;
  projectionReports: ProjectionReportService;
  rentStatements: RentStatementReportService;
  /** Link público de pagamento do saldo devedor (checkout PIX/cartão). */
  paymentLinks: PaymentLinkService;
  rentReceipts: RentReceiptService;
  customerDebts: CustomerDebtService;
  wallet: WalletService;
  paymentGateway: PaymentGateway;
  signatureProvider: SignatureProvider;
  signatureReader: SignatureReadPort;
  signatureRequests: SignatureRequestService;
  bankProvider: BankProvider;
  bankReader: BankReadPort;
  eventBus: EventBus;
  /** Pix in the bank → our charges, as suggestions (never automatic). */
  reconciliation: ReconciliationService;
  /** Bell + push (`notify` is the only way in). */
  notifications: NotificationService;
  /** Asaas notification templates by rental periodicity, and applying them to a customer. */
  asaasNotificationTemplates: AsaasNotificationTemplates;
  /** Domain events → notices, plus the periodic checks (digest, pix to reconcile). */
  notificationRouter: NotificationRouter;
  /** Universal search (Ctrl+K) and its index. */
  search: SearchService;
  searchIndex: SearchIndexService;
  documentTexts: DocumentTextExtractor;
}

function build(): Container {
  // Ports -> concrete adapters (the wiring).
  const socketBus: EventBus = new SocketEventBus(getSocketServer);
  // A rental's money moving (a charge paid, edited or deleted) can move its
  // vehicle between "em contratação" and "reservado": the rentals service is
  // told after the event reaches the screens. Late-bound (rentals is built below).
  let onRentalMoney: ((rentalId: string) => void) | null = null;
  // Events become bell/push notices (late-bound: the router is built below).
  let onNotify: ((event: Parameters<EventBus["publish"]>[0]) => void) | null = null;
  // Something changed somewhere: the search index catches up (debounced).
  const searchStore = new PrismaSearchIndexStore(prisma);
  const searchIndex = new SearchIndexService(new PrismaSearchSource(prisma), searchStore);
  const eventBus: EventBus = {
    publish(event) {
      socketBus.publish(event);
      searchIndex.schedule();
      onNotify?.(event);
      if (
        (event.type === "payment.created" || event.type === "payment.updated" || event.type === "payment.deleted") &&
        event.payload.rentalId
      ) {
        onRentalMoney?.(event.payload.rentalId);
      }
    },
  };
  const storage: FileStorage =
    env.STORAGE_DRIVER === "s3"
      ? new S3FileStorage({
          endpoint: env.S3_ENDPOINT,
          region: env.S3_REGION,
          bucket: env.S3_BUCKET,
          accessKeyId: env.S3_ACCESS_KEY_ID,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY,
          forcePathStyle: env.S3_FORCE_PATH_STYLE,
          publicBaseUrl: env.STORAGE_PUBLIC_BASE_URL,
        })
      : new LocalFileStorage(env.STORAGE_LOCAL_DIR, env.STORAGE_PUBLIC_BASE_URL);
  const pdf: PdfGenerator = new PdfLibGenerator();
  const templateRenderer: TemplateRenderer = new HandlebarsRenderer();
  // Document variables: the schema drives the catalog, the raw source feeds the
  // auto-derived values (so a new column becomes a usable variable by itself).
  const variableSchema: VariableSchemaProvider = new PrismaVariableSchema();
  const variableSource: DocumentVariableSource = new PrismaVariableSource(
    prisma,
  );
  const htmlPdf: HtmlPdfRenderer = new PuppeteerHtmlPdf();


  const vehicleRepo: VehicleRepository = new PrismaVehicleRepository(prisma);
  const companyRepo = new PrismaCompanyRepository(prisma);
  const integrationRepo = new PrismaIntegrationRepository(prisma);
  const campaignLinkRepo = new PrismaCampaignLinkRepository(prisma);
  const leadRepo = new PrismaLeadRepository(prisma);
  const leadActivityRepo = new PrismaLeadActivityRepository(prisma);
  const customerRepo: CustomerRepository = new PrismaCustomerRepository(prisma);
  const rentalRepo: RentalRepository = new PrismaRentalRepository(prisma);
  const contractTemplateRepo: ContractTemplateRepository =
    new PrismaContractTemplateRepository(prisma);
  const contractRepo: ContractRepository = new PrismaContractRepository(prisma);
  const inspectionRequirementRepo: InspectionRequirementRepository =
    new PrismaInspectionRequirementRepository(prisma);
  const inspectionRepo: InspectionRepository = new PrismaInspectionRepository(
    prisma,
  );
  const inspectionPolicyRepo: InspectionPolicyRepository =
    new PrismaInspectionPolicyRepository(prisma);
  const maintenanceRepo: MaintenanceRepository =
    new PrismaMaintenanceRepository(prisma);
  const supplierRepo: SupplierRepository = new PrismaSupplierRepository(prisma);
  const partnerRepo = new PrismaPartnerRepository(prisma);
  const vehicleTypeRepo: VehicleTypeRepository =
    new PrismaVehicleTypeRepository(prisma);
  const categoryRepo: CategoryRepository = new PrismaCategoryRepository(prisma);
  const brandRepo: BrandRepository = new PrismaBrandRepository(prisma);
  const modelRepo: ModelRepository = new PrismaModelRepository(prisma);
  const documentRepo: DocumentRepository = new PrismaDocumentRepository(prisma);
  const documentCategoryRepo: DocumentCategoryRepository =
    new PrismaDocumentCategoryRepository(prisma);
  const webhookRepo: WebhookRepository = new PrismaWebhookRepository(prisma);
  const paymentRepo: PaymentRepository = new PrismaPaymentRepository(prisma);
  const reimbursementRepo: ReimbursementRepository =
    new PrismaReimbursementRepository(prisma);
  const transferRepo = new PrismaTransferRepository(prisma);
  const debtRepo = new PrismaDebtRepository(prisma);
  const walletMethodRepo = new PrismaWalletMethodRepository(prisma);
  const userRepo: UserRepository = new PrismaUserRepository(prisma);
  // Empréstimos TOMADOS pela empresa (o credor é resolvido no serviço, a
  // partir do cadastro — por isso os três repos de credor).
  const debts = new DebtService(
    debtRepo,
    customerRepo,
    supplierRepo,
    userRepo,
    vehicleRepo,
  );
  const hasher: PasswordHasher = new BcryptHasher();

  // Provider config resolves per-call from the DB Integration of the current
  // company, falling back to env (so nothing breaks before the DB is populated,
  // and edits in the UI take effect without a deploy).
  // Lessor data for contracts/proposals: the `companies` row is the source of
  // truth (editable at /gestao/empresa), with the legacy hardcode as a per-field
  // fallback so a half-filled record can never blank out a contract.
  const resolveCompanyVars = async () =>
    toCompanyVars(await companyRepo.getCurrent(), COMPANY);

  const resolveAsaasConfig = async () => {
    const company = await companyRepo.getCurrent();
    const cfg = company
      ? await integrationRepo.findConfig(company.id, "asaas")
      : null;
    return {
      apiUrl: cfg?.apiUrl || env.ASAAS_API_URL,
      apiKey: cfg?.apiKey || env.ASAAS_API_KEY,
      webhookToken: cfg?.webhookToken || env.ASAAS_WEBHOOK_TOKEN,
    };
  };
  const resolveClicksignConfig = async () => {
    const company = await companyRepo.getCurrent();
    const cfg = company
      ? await integrationRepo.findConfig(company.id, "clicksign")
      : null;
    return {
      apiUrl: cfg?.apiUrl || env.CLICKSIGN_API_URL,
      apiToken: cfg?.apiToken || env.CLICKSIGN_API_TOKEN,
      webhookSecret: cfg?.webhookSecret || env.CLICKSIGN_WEBHOOK_SECRET,
    };
  };

  // One Asaas adapter instance serves both the write port (PaymentGateway) and
  // the read-through port (PaymentReadPort).
  const asaas = new AsaasGateway(resolveAsaasConfig);
  const paymentGateway: PaymentGateway = asaas;
  const paymentReader: PaymentReadPort = asaas;
  // One Clicksign adapter instance serves both the write port
  // (SignatureProvider) and the read-through port (SignatureReadPort).
  const clicksign = new ClicksignProvider(resolveClicksignConfig);
  const signatureProvider: SignatureProvider = clicksign;
  const signatureReader: SignatureReadPort = clicksign;

  // The AI (contract/proposal personalization): provider, model and key come
  // only from the DB (Empresa › Integrações) — no env fallback, by the owner's
  // decision. Missing any of the three = the feature is off.
  const resolveAiConfig = async (): Promise<AiConfig | null> => {
    const company = await companyRepo.getCurrent();
    const cfg = company ? await integrationRepo.findConfig(company.id, "ai") : null;
    if (!cfg?.apiKey || !cfg.model) return null;
    if (!(AI_PROVIDERS as readonly string[]).includes(cfg.provider)) return null;
    return { provider: cfg.provider as AiProvider, model: cfg.model, apiKey: cfg.apiKey };
  };
  // Tokens/cost of every AI call, recorded best-effort.
  const aiUsage = new AiUsageService(new PrismaAiUsageRepository(prisma));
  const contractAssistant: ContractAssistant = new LlmContractAssistant(
    resolveAiConfig,
    (params) => aiUsage.record(params),
  );

  // WhatsApp bridge: address + bot key from Empresa › Integrações (no env).
  const resolveWhatsAppConfig = async () => {
    const company = await companyRepo.getCurrent();
    const cfg = company ? await integrationRepo.findConfig(company.id, "whatsapp") : null;
    if (!cfg?.bridgeUrl || !cfg.botKey) return null;
    return {
      bridgeUrl: cfg.bridgeUrl,
      botKey: cfg.botKey,
      backendUrl: cfg.backendUrl ?? "",
      serviceClientId: cfg.serviceClientId ?? "",
      accessClientId: cfg.accessClientId ?? "",
      accessClientSecret: cfg.accessClientSecret ?? "",
    };
  };
  const oauth = new OAuthService(new PrismaOAuthRepository(prisma));
  const whatsapp = new WhatsAppService(
    new HttpWhatsAppBridge(resolveWhatsAppConfig),
    {
      get: resolveWhatsAppConfig,
      setServiceClientId: async (id) => {
        const company = await companyRepo.getCurrent();
        if (!company) return;
        const integration = (await integrationRepo.listByCompany(company.id)).find((i) => i.provider === "whatsapp");
        const cfg = (await integrationRepo.findConfig(company.id, "whatsapp")) ?? {};
        await integrationRepo.upsert(company.id, "whatsapp", { ...cfg, serviceClientId: id }, integration?.active ?? true);
      },
    },
    oauth,
    env.APP_URL,
  );

  const resolveInterConfig = async () => {
    const company = await companyRepo.getCurrent();
    const cfg = company
      ? await integrationRepo.findConfig(company.id, "inter")
      : null;
    // Scopes come from the checkbox group (`scopes`) plus a free-text escape
    // (`scopesExtra`); union them (dedup), falling back to the env scalar.
    const dbScopes = [cfg?.scopes, cfg?.scopesExtra].filter(Boolean).join(" ");
    const scopes = Array.from(
      new Set((dbScopes || env.INTER_SCOPES).split(/\s+/).filter(Boolean)),
    ).join(" ");
    return {
      baseUrl: cfg?.baseUrl || env.INTER_BASE_URL,
      clientId: cfg?.clientId || env.INTER_CLIENT_ID,
      clientSecret: cfg?.clientSecret || env.INTER_CLIENT_SECRET,
      scopes,
      certificate: cfg?.certificate || env.INTER_CERTIFICATE,
      privateKey: cfg?.privateKey || env.INTER_PRIVATE_KEY,
      contaCorrente: cfg?.contaCorrente || env.INTER_CONTA_CORRENTE,
      pixReceivingKey:
        cfg?.pixReceivingKey || env.INTER_PIX_RECEIVING_KEY,
    };
  };
  const inter = new InterBankProvider(resolveInterConfig);
  const bankProvider: BankProvider = inter;
  // Reimbursement pix-out routes to the Inter when configured (free pix), else
  // falls back to Asaas — swapping the executor without touching the domain.
  const transferGateway: TransferGateway = new RoutingTransferGateway(
    inter,
    asaas,
  );

  const documentService = new DocumentService(
    documentRepo,
    documentCategoryRepo,
    vehicleRepo,
    storage,
    pdf,
    eventBus,
    fieldCipher, // FileEncryptor — cifra bytes de docs sensíveis (COMPANY) em repouso
    new FfmpegAudioTranscoder(), // áudio vira MP3 (o .ogg do WhatsApp não toca no iPhone)
  );

  const proposalTemplateRepo = new PrismaProposalTemplateRepository(prisma);
  const proposalRepo = new PrismaProposalRepository(prisma);
  // Km do veículo = leitura mais recente entre vistoria e manutenção (mesmo
  // critério da ficha do veículo) — injetado na proposta para constar no PDF.
  const mileageReader = async (vehicleId: string): Promise<number | null> => {
    const [insp, maint] = await Promise.all([
      inspectionRepo.latestMileageReading(vehicleId),
      maintenanceRepo.latestMileageReading(vehicleId),
    ]);
    return pickLatestMileage(insp, maint);
  };

  // Serviços usados por outros serviços (o questionário orquestra CRM, planos
  // e clientes) precisam existir antes do objeto do container.
  const crm = new CrmService(
    campaignLinkRepo,
    leadRepo,
    leadActivityRepo,
    companyRepo,
    documentService,
    eventBus,
  );
  const leadSignals = new LeadSignalService(
    new PrismaLeadSignalRepository(prisma),
    new MmdbNetworkLookup(),
    () => prisma.customer.findMany({ select: { phone: true, email: true } }),
  );
  const publicBlocks = new PublicBlockService(
    new PrismaPublicBlockRepository(prisma),
    (leadIds) => leadSignals.list(leadIds),
  );
  const plans = new PlanService(new PrismaPlanRepository(prisma), companyRepo);
  const catalogRepo = new PrismaCatalogRepository(prisma);
  const catalog = new CatalogService(catalogRepo, companyRepo, storage, brandRepo, modelRepo);
  const customers = new CustomerService(customerRepo, eventBus, hasher);
  // Locação ativa implica cliente: locação retroativa (source=MANUAL) nunca
  // passou por contrato aqui, então a assinatura não daria conta sozinha.
  const rentals = new RentalService(
    rentalRepo,
    vehicleRepo,
    eventBus,
    (id) => customers.activate(id),
    // Something already came in: a charge paid (Asaas or by hand) or a pix registered.
    async (rentalId) =>
      (await prisma.payment.count({
        where: {
          rentalId,
          OR: [{ paidValue: { gt: 0 } }, { status: { in: ["RECEIVED", "CONFIRMED"] } }],
        },
      })) > 0 || (await prisma.rentReceipt.count({ where: { rentalId } })) > 0,
  );
  // Fired from the event bus (publish is synchronous, so it can't be awaited
  // there). A failure is logged and HEALED by the daily job
  // (`resyncOpenRentalVehicles`), which re-syncs every open rental's vehicle.
  onRentalMoney = (rentalId) => {
    void rentals.syncVehicle(rentalId).catch((error) => console.error("[rentals] sync vehicle", rentalId, error));
  };
  // Assinatura de contrato = negócio fechado (locação → SIGNED, cadastro →
  // cliente, lead → ganho). Um lugar só, usado pelo webhook e pela confirmação
  // manual.
  const contractSigning = new ContractSigningService(
    contractRepo,
    rentals,
    customers,
    crm,
  );

  const reimbursements = new ReimbursementService(
    reimbursementRepo,
    transferGateway,
    eventBus,
    inter, // read-back reader (settles Inter pix by authoritative status)
  );
  const transfers = new TransferService(
    transferRepo,
    // Executors: Inter pays third parties; Asaas only sweeps to own Inter/C6.
    { INTER: inter, ASAAS: asaas },
    {
      INTER: async () => (await inter.getBalance())?.available ?? null,
      ASAAS: async () => asaas.getBalance(),
    },
    paymentReader, // DICT lookup (Asaas)
    // Read-back per source: each provider only knows the pix that left IT.
    { INTER: inter, ASAAS: asaas },
    companyRepo, // enforces the Asaas sweep rule (own accounts only)
    eventBus,
  );

  // Extrato: os pix que NÓS emitimos (transferências + reembolsos aprovados),
  // para o extrato sugerir a nossa descrição no lugar do "Pix enviado" do banco.
  // Vive aqui porque cruza três domínios — o serviço de extrato só recebe a
  // lista pronta, sem conhecer transferência nem reembolso.
  const listEmittedPix = async (): Promise<EmittedPix[]> => {
    const [sent, refunds] = await Promise.all([
      transfers.listAll(),
      reimbursements.listAll(),
    ]);
    const day = (d: Date): string => d.toISOString().slice(0, 10);
    return [
      ...sent
        .filter((t) => t.externalTransferId)
        .map((t) => ({
          source: (t.sourceAccount === "ASAAS" ? "ASAAS" : "INTER") as
            | "ASAAS"
            | "INTER",
          date: day(t.createdAt),
          amount: t.amount,
          description: t.description,
        })),
      ...refunds
        .filter((r) => r.status === "APPROVED" || r.status === "PAID")
        .map((r) => ({
          source: "INTER" as const,
          date: day(r.reviewedAt ?? r.createdAt),
          amount: r.amount,
          description: `Reembolso: ${r.reason}`,
        })),
    ];
  };

  const paymentCardRepo = new PrismaPaymentCardRepository(prisma);
  const paymentCards = new PaymentCardService(paymentCardRepo, userRepo);
  const exchangeRates = new ExchangeRateService(
    new PrismaExchangeRateRepository(prisma),
    new FallbackExchangeRateProvider([new BcbPtaxProvider(), new AwesomeApiProvider()]),
    paymentCardRepo,
  );
  const analytics = new AnalyticsService(
    vehicleRepo,
    rentalRepo,
    maintenanceRepo,
    inspectionRepo,
    supplierRepo,
    debtRepo,
    exchangeRates,
  );

  // Ports -> use-case services.
  // Pix recebidos fora do gateway por locação: a baixa nas cobranças é
  // derivada (da mais antiga para a frente) e refeita a cada mudança.
  const rentReceiptRepo = new PrismaRentReceiptRepository(prisma);
  const rentReceipts = new RentReceiptService(
    rentReceiptRepo,
    paymentRepo,
    rentalRepo,
    eventBus,
  );
  // Débitos do cliente: o quanto já foi pago é derivado (parte da diária ×
  // pagamentos de aluguel) — mesma conta do extrato.
  const customerDebts = new CustomerDebtService(
    new PrismaCustomerDebtRepository(prisma),
    rentalRepo,
    paymentRepo,
    rentReceiptRepo,
  );

  const signatureRequests = new SignatureRequestService(
    new PrismaSignatureRequestRepository(prisma),
    documentService,
    signatureProvider,
    signatureReader,
    eventBus,
    contractSigning,
    // Declared below; only called on "Enviar", long after the container exists.
    (documentId) => contractService.blockersForDocument(documentId),
  );
  const partnerDocuments = new PartnerContractDocumentService(
    partnerRepo,
    vehicleRepo,
    documentService,
    htmlPdf,
    resolveCompanyVars,
  );
  const contractService = new ContractService(
    contractRepo,
    contractTemplateRepo,
    rentalRepo,
    customerRepo,
    vehicleRepo,
    documentService,
    documentCategoryRepo,
    templateRenderer,
    htmlPdf,
    resolveCompanyVars,
    inspectionPolicyRepo,
    variableSchema,
    variableSource,
    contractAssistant,
  );
  const partnerProposals: PartnerProposalService = new PartnerProposalService(
    partnerRepo,
    partnerDocuments,
    signatureRequests,
    // The contract's other documents go with the proposal as their living
    // draft says (or the base text, when nobody opened it yet). Called later,
    // so `contractDrafts` (below) already exists.
    async (instrumentId): Promise<string> =>
      (await contractDrafts.findForPartnerInstrument(instrumentId))?.html ??
      (await partnerDocuments.instrumentDraft(instrumentId)),
  );
  // The contract text under review, shared by the editor, the chat and MCP —
  // a rental's, or a partner contract's (worked on until it is sent).
  const contractDrafts: ContractDraftService = new ContractDraftService(
    new PrismaContractDraftRepository(prisma),
    eventBus,
    async (rentalId, templateId) => (await contractService.buildDraft(rentalId, templateId)).html,
    async (rentalId) => {
      const rental = await rentals.getById(rentalId);
      if (rental.source === "MANUAL") {
        throw new ConflictError("Locação retroativa — anexe o contrato assinado em Documentos.");
      }
      const customer = await customers.getById(rental.customer.id);
      if (!isCnhValid(customer)) {
        const m = customer.driverLicense
          ? "A CNH do cliente está vencida — atualize antes de gerar o contrato"
          : "Informe a CNH do cliente antes de gerar o contrato";
        throw new ValidationError(m, { cnh: m });
      }
    },
    sanitizeContractHtml,
    (partnerContractId) => partnerDocuments.draft(partnerContractId),
    (partnerContractId) => partnerProposals.assertWorkable(partnerContractId),
    {
      buildBody: (instrumentId) => partnerDocuments.instrumentDraft(instrumentId),
      contractOf: async (instrumentId): Promise<string> => {
        const instrument = await partnerRepo.findInstrument(instrumentId);
        if (!instrument) throw new NotFoundError("ContractDocument", instrumentId);
        return instrument.contractId;
      },
    },
  );

  const statements = new StatementService(
    new PrismaStatementRepository(prisma),
    paymentReader,
    inter,
    storage,
    new ExcelJsSpreadsheet(),
    listEmittedPix,
    () => companyRepo.getCurrent(),
    transactionTypeLabel,
  );

  const additionalDrivers = new AdditionalDriverService({
    rentals: rentalRepo,
    findCustomer: (id) => customerRepo.findById(id),
    afterAdd: (rentalId, userId) => contractDrafts.rebuildForRental(rentalId, { via: "template", userId }),
  });

  // Late fees above the rule, given back on the next rent charge. Bound after
  // billing (it lowers charges through it; billing asks it for pending ones).
  // eslint-disable-next-line prefer-const
  let chargeDiscounts: ChargeDiscountService;
  const billing: BillingService = new BillingService(
    paymentGateway,
    customerRepo,
    paymentRepo,
    paymentReader,
    eventBus,
    rentalRepo,
    {
      onRentChargesChanged: (rentalId) => rentReceipts.reallocate(rentalId),
      // Declared below; only called on settlement, after the container exists.
      onChargeSettled: (paymentId): Promise<void> => paymentLinks.onPaymentUpdated(paymentId),
      rentDiscounts: (rentalId, amount) => chargeDiscounts.takeForNewRentCharge(rentalId, amount),
      rentFees: (rentalId) => additionalDrivers.takeForNewRentCharge(rentalId),
    },
  );
  const chargeDiscountRepo = new PrismaChargeDiscountRepository(prisma);
  chargeDiscounts = new ChargeDiscountService({
    store: chargeDiscountRepo,
    source: chargeDiscountRepo,
    findPayment: (id) => paymentRepo.findById(id),
    listRentalCharges: (rentalId) => paymentRepo.listByRental(rentalId),
    updateChargeAmount: (id, amount, dueDate, line) =>
      billing.updateCharge(id, { amount, dueDate, appendDescription: line }),
    updateChargeFine: (id, finePercent) => billing.updateChargeFine(id, finePercent),
    addRentCredit: async (rentalId, credit) => (await rentals.addRentCredit(rentalId, credit)).credit,
    ruleFinePercent: DEFAULT_FINE_PERCENT,
  });
  const reconciliation = new ReconciliationService(
    statements,
    new PrismaReconciliationData(prisma),
    new PrismaReconciliationDismissals(prisma),
    new PrismaBankLinks(prisma),
    {
      registerReceipt: async (input) => {
        await rentReceipts.register(input);
      },
      settleCharge: (paymentId, input) => billing.settleCharge(paymentId, input),
    },
  );
  // Bell + push. No VAPID keys = push off, the bell still works.
  const notificationRepo = new PrismaNotificationRepository(prisma);
  const notifications = new NotificationService(
    notificationRepo,
    env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
      ? new WebPushSender(env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT)
      : null,
    (userId, notification) => getSocketServer()?.to(`user:${userId}`).emit("notification.created", notification),
    // The picked types also go to the WhatsApp group (Integrações › WhatsApp).
    { store: notificationRepo, send: (chatId, text) => whatsapp.sendToGroup(chatId, text), appUrl: env.SPA_GESTAO_URL },
  );
  const notificationRouter = new NotificationRouter(
    notifications,
    prisma,
    () => reconciliation,
    async () => {
      const charges = await billing.listChargesToCollect();
      const total = charges.reduce((sum, c) => sum + paymentAmounts(c.payment).amount, 0);
      return { count: charges.length, total: Math.round(total * 100) / 100 };
    },
  );
  // A rental that becomes real or a signature that goes out links the customer
  // to Asaas (who self-registered publicly is not there yet, by design).
  const asaasNotificationTemplates = new AsaasNotificationTemplates(prisma, paymentReader, paymentGateway);
  const asaasAutolink = new AsaasCustomerAutolink(
    prisma,
    (id) => billing.pushCustomerToAsaas(id),
    (id, ratePeriod) => asaasNotificationTemplates.applyToCustomer(id, templatePeriodFor(ratePeriod)),
  );
  const rentStatements = new RentStatementReportService(
    rentalRepo,
    paymentRepo,
    rentReceiptRepo,
    customerDebts,
    htmlPdf,
  );
  const paymentLinks: PaymentLinkService = new PaymentLinkService(
    new PrismaPaymentLinkRepository(prisma),
    rentals,
    billing,
    paymentGateway,
    rentStatements,
    new PrismaCardFeeConfigRepository(prisma),
    async (id) => (await customerRepo.findById(id))?.name ?? null,
    undefined,
    () => paymentReader.getAccountCardFees(),
    (notice) => notifications.notify({ type: "billing.failed", ...notice }).then(() => undefined),
  );
  onNotify = (event) => {
    notificationRouter.handle(event);
    asaasAutolink.handle(event);
  };

  return {
    additionalDrivers,
    asaasNotificationTemplates,
    notifications,
    notificationRouter,
    customerDocuments: new CustomerDocumentService(
      new AnthropicCustomerDocumentReader(resolveAiConfig, (params) => aiUsage.record(params)),
      customerRepo,
    ),
    vehicleDocuments: new VehicleDocumentService(
      new AnthropicVehicleDocumentReader(resolveAiConfig, (params) => aiUsage.record(params)),
      catalogRepo,
      vehicleTypeRepo,
      categoryRepo,
      companyRepo,
      partnerRepo,
    ),
    vehicles: new VehicleService(
      vehicleRepo,
      categoryRepo,
      brandRepo,
      modelRepo,
      eventBus,
      catalogRepo,
      (vehicleId) => rentals.statusHeldByRental(vehicleId),
    ),
    company: new CompanyService(companyRepo),
    integrations: new IntegrationService(integrationRepo, companyRepo),
    crm,
    leadSignals,
    publicBlocks,
    plans,
    catalog,
    landing: new LandingService(new PrismaLandingRepository(prisma), companyRepo),
    questionnaire: new QuestionnaireService(
      new PrismaQuestionnaireSessionRepository(prisma),
      crm,
      plans,
      customers,
      documentService,
      documentCategoryRepo,
      companyRepo,
    ),
    customers,
    rentals,
    contractTemplates: new ContractTemplateService(contractTemplateRepo),
    contractAssistant,
    proposalTemplates: new ProposalTemplateService(proposalTemplateRepo),
    proposals: new ProposalService(
      proposalRepo,
      proposalTemplateRepo,
      leadRepo,
      vehicleRepo,
      mileageReader,
      documentService,
      documentCategoryRepo,
      templateRenderer,
      htmlPdf,
      resolveCompanyVars,
      variableSchema,
      variableSource,
      crm,
    ),
    contracts: contractService,
    contractDrafts,
    inspectionRequirements: new InspectionRequirementService(
      inspectionRequirementRepo,
    ),
    inspections: new InspectionService(inspectionRepo, documentService),
    inspectionPolicy: new InspectionPolicyService(inspectionPolicyRepo),
    maintenances: new MaintenanceService(maintenanceRepo, rentalRepo),
    maintenanceRequests: new MaintenanceRequestService(new PrismaMaintenanceRequestRepository(prisma), eventBus),
    suppliers: new SupplierService(supplierRepo, paymentCards),
    paymentCards,
    exchangeRates,
    partners: new PartnerService(partnerRepo, vehicleRepo, hasher),
    partnerDocuments,
    partnerProposals,
    analytics,
    birthdays: new BirthdayService(customerRepo, userRepo),
    vehicleTypes: new VehicleTypeService(vehicleTypeRepo),
    categories: new CategoryService(categoryRepo, vehicleTypeRepo),
    brands: new BrandService(brandRepo),
    models: new ModelService(modelRepo),
    documents: documentService,
    notes: new NoteService(new PrismaNoteRepository(prisma), documentService),
    documentCategories: new DocumentCategoryService(documentCategoryRepo),
    users: new UserService(userRepo, hasher),
    webhooks: new WebhookService(webhookRepo),
    // Webhook: what depends on the change (pix allocation, the payment link
    // becoming PAID) runs in the same request — a failure is retried.
    payments: new PaymentService(paymentRepo, eventBus, {
      rentChargesChanged: (rentalId) => rentReceipts.reallocate(rentalId),
      chargeSettled: (paymentId) => paymentLinks.onPaymentUpdated(paymentId),
    }),
    billing,
    chargeDiscounts,
    rentReceipts,
    customerDebts,
    reimbursements,
    transfers,
    debts,
    aiUsage,
    aiPermissions: new AiPermissionService(new PrismaAiPermissionRepository(prisma), aiToolInfos),
    oauth,
    whatsapp,
    resolveAiConfig,
    // Conta do mês: custos fixos, parcelas das dívidas e avulsas (organização;
    // o dinheiro sai por fora).
    expenses: new ExpenseService(
      new PrismaExpenseRepository(prisma),
      supplierRepo,
      debts,
      vehicleRepo,
      exchangeRates,
      paymentCards,
    ),
    // Extrato para conferir/exportar: read-through nas origens, nosso só o que
    // escrevemos (descrição por lançamento) e o .xlsx guardado.
    // Relatório técnico da projeção (PDF p/ contador/investidor): usa a MESMA
    // conta da tela e a cerca de premissas, custo realizado e inadimplência.
    projectionReports: new ProjectionReportService(
      analytics,
      paymentRepo,
      companyRepo,
      htmlPdf,
    ),
    // Extrato da diária para o locatário (PDF): mesma conta da conciliação.
    rentStatements,
    paymentLinks,
    statements,
    reconciliation,
    wallet: new WalletService(walletMethodRepo, paymentReader),
    paymentGateway,
    signatureProvider,
    signatureReader,
    signatureRequests,
    bankProvider,
    bankReader: inter,
    eventBus,
    search: new SearchService(
      searchStore,
      async (cpf) =>
        (
          await prisma.customer.findMany({
            where: { documentHash: fieldCipher.blindIndex(cpf) },
            select: { id: true },
          })
        ).map((c) => c.id),
      (query) => {
        const urls = {
          gestao: env.SPA_GESTAO_URL.replace(/\/$/, ""),
          cliente: env.SPA_CLIENTE_URL.replace(/\/$/, ""),
        };
        return findGuideSections(query, 3).map((s) => ({ id: s.id, title: s.title, text: renderGuide(s, urls) }));
      },
    ),
    searchIndex,
    documentTexts: new DocumentTextExtractor(prisma, storage, fieldCipher),
  };
}

const globalForContainer = globalThis as unknown as {
  container: Container | undefined;
};

export const container: Container =
  globalForContainer.container ?? build();

if (process.env.NODE_ENV !== "production") {
  globalForContainer.container = container;
}
