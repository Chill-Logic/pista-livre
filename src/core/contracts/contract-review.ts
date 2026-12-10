import { DEFAULT_FINE_PERCENT } from "../payments/payment.entity";
import type { Rental } from "../rentals/rental.entity";
import {
  CONTRACT_PAYMENT_METHODS,
  CONTRACT_RENT_BILLING_TIMINGS,
  money as formatMoney,
  short,
} from "./variable-format";

/** "R$ 1.800,00" with a plain space (the formatter uses a no-break one; the text is normalized). */
const money = (value: number) => formatMoney(value).replace(/ /g, " ");

/**
 * The review before a contract goes out: a summary of the rental's main terms
 * (what was agreed, from the rental — not from the text) and the places where
 * the TEXT says something else. Born from LOC-C59FGOHL: a monthly rental whose
 * contract said "por semana" and nobody caught it. Pure: the service feeds it
 * the rental and the contract's HTML.
 */

export interface ContractReviewFacts {
  rate: number;
  ratePeriod: Rental["ratePeriod"];
  paymentMethod: string | null;
  rentBillingTiming: string;
  startDate: Date;
  endDate: Date | null;
  cautionTotal: number | null;
  customerName: string;
  vehicleLabel: string;
  /** The rental's maintenance rule (COMPANY | CUSTOMER_OIL); omitted = not checked. */
  maintenanceRule?: string | null;
  /** Names of everyone who signs as a person (customer + additional drivers). */
  partyNames?: string[];
  /**
   * Additional drivers of the rental: each must be named in the text (a draft
   * frozen before the driver went in would be signed without him).
   */
  additionalDriverNames?: string[];
  /** How many signature lines the contract must have (company + people); omitted = not checked. */
  expectedSigners?: number;
}

export interface ContractReviewItem {
  label: string;
  value: string;
}

export interface ContractIssue {
  /** Stable code (the screen may group by it). */
  code:
    | "rate"
    | "period"
    | "end_date"
    | "caution"
    | "payment_method"
    | "fine"
    | "unfilled"
    | "placeholder"
    | "empty_field"
    | "name_case"
    | "maintenance_rule"
    | "missing_driver"
    | "signatures";
  message: string;
}

const PERIOD_LABEL: Record<string, string> = {
  DAILY: "por dia",
  WEEKLY: "por semana",
  MONTHLY: "por mês",
  YEARLY: "por ano",
};

/** Words that mean a period, by period. */
const PERIOD_WORDS: Record<string, RegExp> = {
  DAILY: /\bpor dia\b|\bdi[aá]ria\b|\bdi[aá]rio\b/i,
  WEEKLY: /\bpor semana\b|\bsemanal\b|\bsemana\b/i,
  MONTHLY: /\bpor m[eê]s\b|\bmensal\b|\bmensalidade\b/i,
  YEARLY: /\bpor ano\b|\banual\b/i,
};

/** The contract's HTML as plain text (tags out, entities and spaces normalized). */
export function contractText(html: string): string {
  return html
    // A line break in the SOURCE is just a space (the template wraps long
    // paragraphs); only tags make lines.
    .replace(/\s*\n\s*/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|h[1-6]|div)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t ]+/g, " ");
}

/** What the screen shows as "o combinado": the rental's terms in words. */
export function contractSummary(facts: ContractReviewFacts): ContractReviewItem[] {
  const items: ContractReviewItem[] = [
    { label: "Locatário", value: facts.customerName },
    { label: "Veículo", value: facts.vehicleLabel },
    { label: "Valor", value: `${money(facts.rate)} ${PERIOD_LABEL[facts.ratePeriod] ?? ""}`.trim() },
    {
      label: "Forma de pagamento",
      value: facts.paymentMethod
        ? (CONTRACT_PAYMENT_METHODS[facts.paymentMethod] ?? facts.paymentMethod)
        : "Não informada",
    },
    {
      label: "Cobrança",
      value: CONTRACT_RENT_BILLING_TIMINGS[facts.rentBillingTiming] ?? facts.rentBillingTiming,
    },
    {
      label: "Prazo",
      value: facts.endDate
        ? `${short(facts.startDate)} a ${short(facts.endDate)}`
        : `A partir de ${short(facts.startDate)}, sem data de fim`,
    },
    {
      label: "Caução",
      value: facts.cautionTotal && facts.cautionTotal > 0 ? money(facts.cautionTotal) : "Sem caução",
    },
  ];
  return items;
}

/**
 * The sentence that carries the rent value: from the value to the end of its
 * sentence (a dot followed by a space or line end — "R$ 1.800,00" has a dot
 * of its own, so a bare "." doesn't end it).
 */
function valueSentence(text: string, value: string): string | null {
  const at = text.indexOf(value);
  if (at < 0) return null;
  const rest = text.slice(at + value.length);
  const end = rest.search(/\.(\s|$)/);
  return text.slice(at, at + value.length + (end < 0 ? rest.length : end));
}

/** Where the contract text disagrees with the rental. Empty = nothing found. */
export function checkContractText(text: string, facts: ContractReviewFacts): ContractIssue[] {
  const issues: ContractIssue[] = [];
  const rate = money(facts.rate);
  const sentence = valueSentence(text, rate);

  if (!sentence) {
    issues.push({ code: "rate", message: `O valor do aluguel (${rate}) não aparece no contrato.` });
  } else {
    const expected = PERIOD_LABEL[facts.ratePeriod] ?? "";
    const wrong = Object.entries(PERIOD_WORDS).find(
      ([period, words]) => period !== facts.ratePeriod && words.test(sentence),
    );
    if (wrong) {
      issues.push({
        code: "period",
        message: `O contrato diz "${sentence.trim()}", mas a locação é ${expected}.`,
      });
    }
  }

  if (facts.endDate && !text.includes(short(facts.endDate))) {
    issues.push({
      code: "end_date",
      message: `A locação vai até ${short(facts.endDate)}, mas essa data não aparece no contrato.`,
    });
  }

  if (facts.cautionTotal && facts.cautionTotal > 0 && !text.includes(money(facts.cautionTotal))) {
    issues.push({
      code: "caution",
      message: `A caução de ${money(facts.cautionTotal)} não aparece no contrato.`,
    });
  }

  if (/pago (por|via)\s*[,.]/i.test(text)) {
    issues.push({ code: "payment_method", message: "A forma de pagamento ficou em branco no contrato." });
  }

  // The late fee written in the contract must be the one the charges use.
  const fine = /multa\s+de\s+(\d+(?:[.,]\d+)?)\s*%/i.exec(text);
  if (fine && Number(fine[1].replace(",", ".")) !== DEFAULT_FINE_PERCENT) {
    issues.push({
      code: "fine",
      message: `O contrato diz multa de ${fine[1]}%, mas as cobranças usam ${String(DEFAULT_FINE_PERCENT).replace(".", ",")}% (Configurações › Regras de cobrança).`,
    });
  }

  if (/\{\{[^}]*\}\}/.test(text)) {
    issues.push({ code: "unfilled", message: "Ficou campo do modelo sem preencher ({{…}})." });
  }

  const placeholders = placeholderSnippets(text);
  if (placeholders.length) {
    issues.push({
      code: "placeholder",
      message: `O contrato tem texto provisório: ${placeholders.map((p) => `"${p}"`).join(", ")}. Preencha o dado de verdade (no cadastro ou no texto).`,
    });
  }

  const blanks = emptySpotSnippets(text);
  if (blanks.length) {
    issues.push({
      code: "empty_field",
      message: `Ficou dado em branco no texto: ${blanks.map((b) => `"${b}"`).join(", ")}.`,
    });
  }

  for (const name of facts.partyNames ?? [facts.customerName]) {
    const lower = lowercaseNameWords(name);
    if (lower.length) {
      issues.push({
        code: "name_case",
        message: `O nome "${name}" tem palavra começando com minúscula (${lower.join(", ")}). Corrija o nome no cadastro antes de gerar.`,
      });
    }
  }

  if (facts.maintenanceRule) {
    const customerOil = textSaysCustomerPaysOil(text);
    if (facts.maintenanceRule === "CUSTOMER_OIL" && customerOil !== true) {
      issues.push({
        code: "maintenance_rule",
        message:
          "Na locação, a troca de óleo é do cliente, mas o contrato não diz isso. Ajuste o texto (ou a regra de manutenção da locação).",
      });
    }
    if (facts.maintenanceRule !== "CUSTOMER_OIL" && customerOil === true) {
      issues.push({
        code: "maintenance_rule",
        message:
          'O contrato põe a troca de óleo por conta do LOCATÁRIO, mas na locação a manutenção é da empresa. Ajuste o texto ou mude a regra da locação para "cliente cuida do óleo".',
      });
    }
  }

  const plain = foldName(text);
  const missing = (facts.additionalDriverNames ?? []).filter((n) => n.trim() && !plain.includes(foldName(n)));
  if (missing.length) {
    issues.push({
      code: "missing_driver",
      message: `${missing.length === 1 ? "O condutor adicional" : "Os condutores adicionais"} ${missing.map((n) => `"${n}"`).join(", ")} não ${missing.length === 1 ? "aparece" : "aparecem"} no contrato. Refaça o rascunho a partir do modelo (ou inclua no texto) antes de gerar.`,
    });
  }

  if (facts.expectedSigners != null) {
    const lines = (text.match(/_{8,}/g) ?? []).length;
    const reps = (text.match(/\bRep\.\s*por\s*:/gi) ?? []).length;
    if (lines > facts.expectedSigners || reps > 1) {
      issues.push({
        code: "signatures",
        message: `As assinaturas aparecem repetidas (${lines} linhas de assinatura para ${facts.expectedSigners} assinantes). Apague do texto as linhas de assinatura: o sistema acrescenta o bloco certo sozinho.`,
      });
    }
  }

  return issues;
}

/** Case, accents and spacing out, to find a name in the text. */
function foldName(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Name particles that are written in lowercase. */
const NAME_PARTICLES = new Set(["da", "de", "do", "das", "dos", "e", "di", "du", "del", "la", "le", "van", "von", "y"]);

/** Words of a person's name that start lowercase (particles aside): "miranda". */
export function lowercaseNameWords(name: string): string[] {
  return name
    .trim()
    .split(/\s+/)
    .filter((word) => /^\p{Ll}/u.test(word) && !NAME_PARTICLES.has(word));
}

/** Placeholder text left in the contract: "[a preencher]", "XXX", "???", "a definir", "TODO". */
const PLACEHOLDER_RE =
  /\[[^\]\n]{0,60}\]|\bX{3,}\b|\?{3,}|\b(?:a|para) (?:preencher|definir|completar|confirmar)\b|\bpreencher depois\b|\bTODO\b/gi;

function placeholderSnippets(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER_RE)].map((m) => m[0].trim()))].slice(0, 5);
}

/** Spots where a merged value came out empty: "Brasileiro(a), , ,", "nº ,", "( )", "à ,". */
const EMPTY_SPOT_RE = /,[ \t]*,|\bn[º°][ \t]*[,.;)]|\([ \t]*\)|(?:^|\s)(?:à|ao|em|de)[ \t]+,/g;

function emptySpotSnippets(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(EMPTY_SPOT_RE)) {
    const at = m.index ?? 0;
    out.push(text.slice(Math.max(0, at - 25), at + m[0].length + 5).replace(/\s+/g, " ").trim());
    if (out.length >= 3) break;
  }
  return out;
}

const OIL_CHANGE_RE = /trocas?\s+d[eo]\s+[óo]leo/i;
const DUTY_RE =
  /(?:conta|cargo|responsabilidade|custo)\s+d[oa]\s+(LOCAT[AÁ]RIO|LOCADORA)|\b(?:o|a)\s+(LOCAT[AÁ]RIO|LOCADORA)\s+(?:dever[aá]|arcar[aá]|custear[aá]|providenciar[aá]|realizar[aá]|far[aá]|[ée] respons[aá]vel|ser[aá] respons[aá]vel)/gi;

/**
 * Who the text puts in charge of the oil change: true = the LOCATÁRIO, false =
 * the LOCADORA, null = the text doesn't say. Read sentence by sentence: the
 * party "por conta / a cargo / de responsabilidade" in the sentence that names
 * the oil change ("checagem diária (pneus e óleo)" alone is not an oil change).
 */
export function textSaysCustomerPaysOil(text: string): boolean | null {
  const sentences = text.split(/\n+|(?<=[\p{L})\]])\.\s+/u);
  let company = false;
  for (const sentence of sentences) {
    if (!OIL_CHANGE_RE.test(sentence)) continue;
    const parties = [...sentence.matchAll(DUTY_RE)].map((m) => (m[1] ?? m[2]).toUpperCase());
    if (parties.some((p) => p.startsWith("LOCAT"))) return true;
    if (parties.includes("LOCADORA")) company = true;
  }
  return company ? false : null;
}

/** Fields that must never print empty in a contract (they qualify the parties and the vehicle). */
export const REQUIRED_CONTRACT_FIELDS = [
  "customer.name",
  "customer.cpf",
  "customer.rg",
  "customer.nationality",
  "customer.maritalStatus",
  "customer.profession",
  "customer.cnh",
  "customer.address",
  "customer.city",
  "customer.state",
  "customer.zip",
  "customer.phone",
  "customer.email",
  "vehicle.brandModel",
  "vehicle.year",
  "vehicle.color",
  "vehicle.plate",
  "vehicle.renavam",
  "vehicle.chassis",
  "rental.weeklyRate",
  "rental.paymentMethod",
] as const;

/** Item fields of `additionalDrivers.list` that must never print empty. */
export const REQUIRED_DRIVER_FIELDS = [
  "name",
  "nationality",
  "maritalStatus",
  "profession",
  "cpf",
  "rg",
  "cnh",
  "address",
  "phone",
  "email",
] as const;

export interface EmptyTemplateField {
  /** Whose record to fix: "Cliente", "Veículo", "Locação" or the driver's name. */
  owner: string;
  /** Human label of the field ("Estado civil"). */
  label: string;
}

function lookup(source: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined,
      source,
    );
}

const isBlank = (value: unknown) => value == null || String(value).trim() === "";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The template prints `{{path}}` and does not guard it with `{{#if path}}`/`{{#unless path}}`. */
function printsUnguarded(template: string, path: string): boolean {
  const p = escapeRegExp(path);
  const printed = new RegExp(`\\{\\{\\{?\\s*${p}\\s*\\}?\\}\\}`).test(template);
  const guarded = new RegExp(`\\{\\{\\s*#(?:if|unless)\\s+${p}\\s*\\}\\}`).test(template);
  return printed && !guarded;
}

const FIELD_OWNER: Record<string, string> = { customer: "Cliente", vehicle: "Veículo", rental: "Locação" };

/**
 * Required fields the template prints that came out empty for THIS rental
 * (customer, vehicle, additional drivers). The cure is the record, not the text.
 */
export function emptyTemplateFields(
  template: string,
  variables: Record<string, unknown>,
  labels: { field: (path: string) => string; item: (field: string) => string },
): EmptyTemplateField[] {
  const out: EmptyTemplateField[] = [];
  for (const path of REQUIRED_CONTRACT_FIELDS) {
    if (printsUnguarded(template, path) && isBlank(lookup(variables, path))) {
      out.push({ owner: FIELD_OWNER[path.split(".")[0]] ?? "Cliente", label: labels.field(path) });
    }
  }
  const drivers = lookup(variables, "additionalDrivers.list");
  if (Array.isArray(drivers) && /\{\{\s*#each\s+additionalDrivers\.list\s*\}\}/.test(template)) {
    for (const driver of drivers as Record<string, unknown>[]) {
      for (const field of REQUIRED_DRIVER_FIELDS) {
        if (printsUnguarded(template, `this.${field}`) && isBlank(driver[field])) {
          out.push({ owner: String(driver.name || "Condutor adicional"), label: labels.item(field) });
        }
      }
    }
  }
  return out;
}

/** One issue listing every empty required field, grouped by whose record to fix. */
export function emptyFieldsIssue(fields: EmptyTemplateField[]): ContractIssue | null {
  if (!fields.length) return null;
  const byOwner = new Map<string, string[]>();
  for (const f of fields) {
    const list = byOwner.get(f.owner) ?? [];
    if (!list.includes(f.label)) list.push(f.label);
    byOwner.set(f.owner, list);
  }
  const parts = [...byOwner].map(([owner, list]) => `${owner}: ${list.join(", ")}`);
  return {
    code: "empty_field",
    message: `Faltam dados no cadastro, e o contrato sairia com campo em branco — ${parts.join("; ")}.`,
  };
}
