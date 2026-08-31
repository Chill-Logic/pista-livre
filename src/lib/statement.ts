import type { AsaasTransaction } from "@/core/ports/payment-read.port";
import type { BankTransaction } from "@/core/ports/bank-read.port";
import { isCompanySelf, type CompanyLike } from "@/core/shared/company-match";

export type { CompanyLike };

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

/**
 * A transfer between our OWN bank accounts — money changing pockets, not
 * revenue/expense. Delegates to the domain helper (name/CNPJ match).
 */
export function isInternalTransfer(
  description: string,
  company: CompanyLike,
): boolean {
  return isCompanySelf(description, company);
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

/** A pix we EMITTED (Transfer or reembolso), to overlay onto the bank line. */
export interface EmittedPix {
  source: StatementSource;
  date: string; // YYYY-MM-DD
  amount: number; // positive
  description: string; // OUR description (carries "· por <usuário>")
}

function matchKey(source: string, date: string | null, amount: number): string {
  return `${source}|${(date ?? "").slice(0, 10)}|${Math.round(Math.abs(amount) * 100)}`;
}

/**
 * Replace the bank's generic description ("Pix enviado") with OUR description for
 * outgoing lines we originated. Matches by (source, calendar date, amount) — and
 * ONLY when that key maps to exactly ONE emitted pix, so an ambiguous match never
 * mislabels a line (the bank text is kept instead). Bank IDs/endToEnd aren't
 * exposed per line in the read-through, hence the heuristic.
 */
export function applyOwnDescriptions(
  rows: StatementRow[],
  emitted: EmittedPix[],
): StatementRow[] {
  const count = new Map<string, number>();
  const desc = new Map<string, string>();
  for (const e of emitted) {
    const k = matchKey(e.source, e.date, e.amount);
    count.set(k, (count.get(k) ?? 0) + 1);
    desc.set(k, e.description);
  }
  const used = new Set<string>();
  return rows.map((r) => {
    if (r.amount >= 0) return r; // only outgoing (débito)
    const k = matchKey(r.source, r.date, r.amount);
    if (count.get(k) === 1 && !used.has(k) && desc.has(k)) {
      used.add(k);
      return { ...r, description: desc.get(k) as string };
    }
    return r;
  });
}
