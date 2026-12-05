import type { AiToolInfo } from "@/core/ai-tools/ai-tool.entity";
import { withFuzzyFallback } from "./fuzzy-fallback";
import type { AiTool } from "./shared";
import { COMMERCIAL_TOOLS } from "./tools/commercial";
import { COMPANY_TOOLS } from "./tools/company";
import { CONTRACT_TOOLS } from "./tools/contracts";
import { CRM_WRITE_TOOLS } from "./tools/crm-write";
import { DRAFT_TOOLS } from "./tools/draft";
import { EXPENSE_WRITE_TOOLS } from "./tools/expense-write";
import { FINANCE_TOOLS } from "./tools/finance";
import { GAP_ADMIN_TOOLS, GAP_TOOLS } from "./tools/gaps";
import { GUIDE_TOOLS } from "./tools/guide";
import { MAINTENANCE_WRITE_TOOLS } from "./tools/maintenance-write";
import { MAINTENANCE_REQUEST_TOOLS } from "./tools/maintenance-requests";
import { OPERATIONS_TOOLS } from "./tools/operations";
import { PARTNER_TOOLS } from "./tools/partners";
import { PARTNER_CONTRACT_WRITE_TOOLS } from "./tools/partner-contract-write";
import { REGISTER_TOOLS } from "./tools/registers";
import { REIMBURSEMENT_TOOLS } from "./tools/reimbursement-write";
import { REGISTRATION_WRITE_TOOLS } from "./tools/registration-write";
import { RECONCILIATION_TOOLS, RECONCILIATION_WRITE_TOOLS } from "./tools/reconciliation";
import { SEARCH_TOOLS } from "./tools/search";
import { STATEMENT_TOOLS, STATEMENT_WRITE_TOOLS } from "./tools/statement";
import { PAYMENT_LINK_TOOLS, PAYMENT_LINK_WRITE_TOOLS } from "./tools/payment-links";
import { BILLING_SETTINGS_TOOLS, BILLING_SETTINGS_WRITE_TOOLS } from "./tools/billing-settings";
import { ATTACHMENT_TOOLS } from "./tools/attachments";
import { NOTE_TOOLS, NOTE_WRITE_TOOLS } from "./tools/notes";
import { ADDITIONAL_DRIVER_TOOLS, ADDITIONAL_DRIVER_WRITE_TOOLS } from "./tools/additional-drivers";
import { MAINTENANCE_RULE_WRITE_TOOLS } from "./tools/maintenance-rule";
import { WHATSAPP_TOOLS } from "./tools/whatsapp";
import { CUSTOMER_DEBT_TOOLS } from "./tools/customer-debts";
import { FINE_REVIEW_TOOLS, FINE_REVIEW_WRITE_TOOLS } from "./tools/fine-review";

export type { AiTool } from "./shared";

/**
 * The AI tools of the system: ONE catalog for the in-app chat and the MCP
 * server, one file per area under `tools/`. Read tools only look (small,
 * explicit projections — never a CPF, never money moving); draft tools edit
 * the document open in the editor and save nothing (the human saves); write
 * tools only PROPOSE — they run after the person confirms (`actions.ts`).
 * Who may call what is AiPermissionService.
 */
const AREAS: [area: string, tools: AiTool[]][] = [
  ["Cadastros", REGISTER_TOOLS],
  ["Empresa", COMPANY_TOOLS],
  ["Contratos", CONTRACT_TOOLS],
  ["Financeiro", [...FINANCE_TOOLS, ...CUSTOMER_DEBT_TOOLS, ...FINE_REVIEW_TOOLS, ...RECONCILIATION_TOOLS, ...STATEMENT_TOOLS, ...PAYMENT_LINK_TOOLS, ...BILLING_SETTINGS_TOOLS]],
  ["Operação", [...OPERATIONS_TOOLS, ...NOTE_TOOLS, ...WHATSAPP_TOOLS, ...ADDITIONAL_DRIVER_TOOLS]],
  ["Comercial e painel", COMMERCIAL_TOOLS],
  ["Parceiros", PARTNER_TOOLS],
  ["CRM (escrita)", CRM_WRITE_TOOLS],
  ["Documentos enviados", ATTACHMENT_TOOLS],
  ["Cadastro por documentos (escrita)", REGISTRATION_WRITE_TOOLS],
  ["Manutenção e débitos (escrita)", MAINTENANCE_WRITE_TOOLS],
  ["Pedidos de manutenção", MAINTENANCE_REQUEST_TOOLS],
  ["Reembolsos", REIMBURSEMENT_TOOLS],
  ["Despesas (escrita)", EXPENSE_WRITE_TOOLS],
  ["Notas (escrita)", NOTE_WRITE_TOOLS],
  ["Condutores adicionais (escrita)", ADDITIONAL_DRIVER_WRITE_TOOLS],
  ["Regra de manutenção (escrita)", MAINTENANCE_RULE_WRITE_TOOLS],
  ["Extrato (escrita)", STATEMENT_WRITE_TOOLS],
  ["Cobrança do saldo (escrita)", PAYMENT_LINK_WRITE_TOOLS],
  ["Cobrança e cliente (escrita)", [...BILLING_SETTINGS_WRITE_TOOLS, ...FINE_REVIEW_WRITE_TOOLS, ...RECONCILIATION_WRITE_TOOLS]],
  ["Parceiros (escrita)", PARTNER_CONTRACT_WRITE_TOOLS],
  ["Documento no editor", DRAFT_TOOLS],
  ["Busca", SEARCH_TOOLS],
  ["Auditoria", GAP_ADMIN_TOOLS],
  ["Sempre ligada", [...GUIDE_TOOLS, ...GAP_TOOLS]],
];

// Searches that find nothing exact answer the closest names (to offer, never pick).
export const AI_TOOLS: AiTool[] = AREAS.flatMap(([, tools]) => tools).map(withFuzzyFallback);

const AREA_OF = new Map(AREAS.flatMap(([area, tools]) => tools.map((t) => [t.name, area] as const)));

/** The catalog without implementations (screens, grants, MCP listing). */
export function aiToolInfos(): AiToolInfo[] {
  return AI_TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    kind: tool.kind,
    channels: tool.channels,
    inputSchema: tool.inputSchema,
    defaultOff: tool.kind === "write" ? tool.defaultOn !== true : tool.defaultOff === true,
    area: AREA_OF.get(tool.name) ?? "",
    alwaysOn: tool.kind !== "write" && tool.alwaysOn === true,
    readOnly: tool.kind === "read" && tool.savesRecord !== true,
  }));
}

export function aiToolByName(name: string): AiTool | undefined {
  return AI_TOOLS.find((t) => t.name === name);
}
