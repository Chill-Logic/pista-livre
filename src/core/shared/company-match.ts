/**
 * Detect whether a counterparty (by name or CNPJ) is the company ITSELF — i.e. a
 * transfer between our own accounts, not revenue/expense. Domain-pure so both the
 * statement view (lib) and the transfer rules (core) share one implementation.
 */
export interface CompanyLike {
  tradeName?: string | null;
  legalName?: string | null;
  document?: string | null;
}

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when `counterparty` (a name or a description) refers to the company itself. */
export function isCompanySelf(
  counterparty: string,
  company: CompanyLike,
): boolean {
  const d = normalizeName(counterparty);
  const names = [company.tradeName, company.legalName]
    .filter((n): n is string => !!n && n.trim().length >= 6)
    .map(normalizeName);
  if (names.some((n) => d.includes(n))) return true;
  const doc = (company.document ?? "").replace(/\D/g, "");
  return doc.length >= 11 && d.replace(/\D/g, "").includes(doc);
}
