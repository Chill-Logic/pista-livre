/**
 * The universal search (Ctrl+K): one row per thing worth finding, rebuilt from
 * the real tables (never a second truth — see SearchIndexService). Only small,
 * explicit projections: encrypted PII (CPF, RG, CNH, address) never enters.
 */

/**
 * Kinds of record, in the order the owner looks for them most (2026-11-12:
 * locações › cobranças › clientes › veículos); the rest follow the plan.
 */
export const SEARCH_ENTITY_TYPES = [
  "rental",
  "payment",
  "customer",
  "vehicle",
  "maintenance",
  "maintenanceRequest",
  "customerDebt",
  "receipt",
  "lead",
  "proposal",
  "document",
  "inspection",
  "debt",
  "expense",
  "supplier",
  "partner",
] as const;

export type SearchEntityType = (typeof SEARCH_ENTITY_TYPES)[number];

export function isSearchEntityType(value: string): value is SearchEntityType {
  return (SEARCH_ENTITY_TYPES as readonly string[]).includes(value);
}

/** Group titles, in Portuguese (the screen and the AI tool read them). */
export const SEARCH_TYPE_LABELS: Record<SearchEntityType, string> = {
  rental: "Locações",
  payment: "Cobranças",
  customer: "Clientes",
  vehicle: "Veículos",
  maintenance: "Manutenções",
  maintenanceRequest: "Pedidos de manutenção",
  customerDebt: "Débitos de clientes",
  receipt: "Pix recebidos",
  lead: "Leads",
  proposal: "Propostas",
  document: "Documentos",
  inspection: "Vistorias",
  debt: "Dívidas da empresa",
  expense: "Contas do mês",
  supplier: "Custos fixos",
  partner: "Parceiros",
};

/** One labelled fact for the preview ("Situação: Ativa"). */
export interface SearchDetail {
  label: string;
  value: string;
}

/** What the indexer writes (one per record). */
export interface SearchEntry {
  entityType: SearchEntityType;
  entityId: string;
  companyId: string | null;
  title: string;
  subtitle: string | null;
  /** Longer free text (notes, description, a PDF's text): searched, shown as a snippet. */
  body: string | null;
  /** Exact tokens (plate, code, phone digits, e-mail…), searched but not shown. */
  keywords: string | null;
  /** Where Enter goes: the record itself or its parent (a charge opens its rental). */
  targetType: string;
  targetId: string | null;
  /** Calendar days it is about (due, paid, performed…), `YYYY-MM-DD`. */
  dates: string[];
  /** Money values it carries (amount, paid…), in reais. */
  amounts: number[];
  /** 0–3: alive things first (an active rental, an overdue charge). */
  boost: number;
  /** For recency and ordering. */
  occurredAt: Date | null;
  details: SearchDetail[];
}

/** A row that came back from the index for a query. */
export interface SearchHit {
  entityType: SearchEntityType;
  entityId: string;
  title: string;
  subtitle: string | null;
  body: string | null;
  targetType: string;
  targetId: string | null;
  boost: number;
  occurredAt: Date | null;
  details: SearchDetail[];
  /** From the database: text rank + similarity (0..~5). */
  score: number;
  /** How it matched: a recognized pattern (plate, CPF…) beats plain text. */
  match: "pattern" | "text";
}
