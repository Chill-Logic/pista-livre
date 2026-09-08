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

/** An account owner as the bank/DICT reports it (name + possibly masked document). */
export interface CounterpartyOwner {
  name?: string | null;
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

/**
 * Legal-entity noise that the bank's owner name usually drops ("PISTA LIVRE
 * LOCACOES" vs "PISTA LIVRE LOCACOES LTDA"). Stripped on both sides so the
 * comparison is about the actual name.
 */
const CORPORATE_NOISE =
  /\b(ltda|limitada|eireli|epp|mei|me|s\s*\/?\s*a|sa|s\s*\/?\s*s|cia|companhia|sociedade|empresarial|individual)\b/g;

/** Company-name form for comparison: accentless, suffix-free, alphanumeric only. */
export function normalizeCompanyName(s: string): string {
  return normalizeName(s)
    .replace(CORPORATE_NOISE, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Document chars and mask wildcards only (`***.456.789-**` → `***456789**`).
 * Keeps letters because the new CNPJ is alphanumeric (IN RFB 2.229/2024).
 */
function docPattern(value: string): string {
  return value.toUpperCase().replace(/[^0-9A-Z*]/g, "");
}

/**
 * Compare two documents tolerating provider masking (DICT returns CPF partially
 * masked). `null` when there is nothing conclusive to compare (missing doc, or
 * too few digits revealed) — the caller then falls back to the name.
 */
export function documentsMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean | null {
  const x = docPattern(a ?? "");
  const y = docPattern(b ?? "");
  if (x.length < 11 || y.length < 11 || x.length !== y.length) return null;
  let revealed = 0;
  for (let i = 0; i < x.length; i += 1) {
    if (x[i] === "*" || y[i] === "*") continue;
    if (x[i] !== y[i]) return false;
    revealed += 1;
  }
  // A fully masked doc proves nothing; require enough revealed digits.
  return revealed >= 5 ? true : null;
}

/** True when the two names refer to the same company (either may be the shorter form). */
function namesMatch(a: string, b: string): boolean {
  const x = normalizeCompanyName(a);
  const y = normalizeCompanyName(b);
  if (x.length < 6 || y.length < 6) return false;
  return x.includes(y) || y.includes(x);
}

/**
 * True when a bank/DICT account owner IS the company (own-account sweep). The
 * document decides when both sides have one — same CNPJ is us, a different CNPJ
 * is somebody else even with a look-alike name; the name is the fallback and
 * matches in BOTH directions (the bank drops "LTDA", we store it).
 */
export function isCompanyOwnAccount(
  owner: CounterpartyOwner,
  company: CompanyLike,
): boolean {
  const byDocument = documentsMatch(owner.document, company.document);
  if (byDocument !== null) return byDocument;
  const name = owner.name?.trim();
  if (!name) return false;
  return [company.tradeName, company.legalName].some(
    (n) => !!n && namesMatch(name, n),
  );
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
