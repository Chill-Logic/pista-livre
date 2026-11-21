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
}

export interface ContractReviewItem {
  label: string;
  value: string;
}

export interface ContractIssue {
  /** Stable code (the screen may group by it). */
  code: "rate" | "period" | "end_date" | "caution" | "payment_method" | "fine" | "unfilled";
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

  return issues;
}
