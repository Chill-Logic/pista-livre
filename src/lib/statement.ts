import type { AsaasTransaction } from "@/core/ports/payment-read.port";
import type { BankTransaction } from "@/core/ports/bank-read.port";

/** A statement source (bank/provider). Grows with C6, etc. */
export type StatementSource = "Asaas" | "Inter";

/** A normalized statement line for the consolidated (managerial) view/export. */
export interface StatementRow {
  key: string;
  source: StatementSource;
  date: string | null;
  description: string;
  /** Signed: negative = saída. */
  amount: number;
  /** Transfer between our own accounts (not revenue/expense). */
  internal: boolean;
}

export interface CompanyLike {
  tradeName?: string | null;
  legalName?: string | null;
  document?: string | null;
}

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A transfer between our OWN bank accounts (same company) — money changing
 * pockets, not revenue/expense. Detected by the counterparty in the description
 * being the company itself (name or CNPJ). Tagged so it never inflates cash-in/out.
 */
export function isInternalTransfer(
  description: string,
  company: CompanyLike,
): boolean {
  const d = normalize(description);
  const names = [company.tradeName, company.legalName]
    .filter((n): n is string => !!n && n.trim().length >= 6)
    .map(normalize);
  if (names.some((n) => d.includes(n))) return true;
  const doc = (company.document ?? "").replace(/\D/g, "");
  return doc.length >= 11 && d.replace(/\D/g, "").includes(doc);
}

/** Merge Asaas + Inter statements into one feed, newest first, tagging internals. */
export function mergeStatements(
  asaas: AsaasTransaction[],
  inter: BankTransaction[],
  company: CompanyLike,
): StatementRow[] {
  return [
    ...asaas.map((t, i) => {
      const description = t.description ?? "—";
      return {
        key: `a-${t.id ?? i}`,
        source: "Asaas" as const,
        date: t.date,
        description,
        amount: t.value,
        internal: isInternalTransfer(description, company),
      };
    }),
    ...inter.map((t, i) => {
      const description = t.title ?? t.description ?? "—";
      return {
        key: `i-${i}`,
        source: "Inter" as const,
        date: t.date,
        description,
        amount: t.operation === "D" ? -t.amount : t.amount,
        internal: isInternalTransfer(description, company),
      };
    }),
  ].sort(
    (a, b) => new Date(b.date ?? 0).getTime() - new Date(a.date ?? 0).getTime(),
  );
}
