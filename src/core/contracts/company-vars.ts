import type { Company } from "../companies/company.entity";
import { formatCnpj } from "../shared/cnpj";

/**
 * Lessor data as documents consume it. Sourced from the `companies` table (the
 * screen at /gestao/empresa is the source of truth), falling back FIELD BY FIELD
 * to the legacy hardcode so a half-filled record can never blank out a contract.
 */
export interface CompanyVars {
  legalName: string;
  cnpj: string;
  address: string;
  zip: string;
  representative: string;
  city: string;
}

function pick(value: string | null | undefined, fallback: string): string {
  const v = (value ?? "").trim();
  return v || fallback;
}

export function toCompanyVars(
  company: Company | null,
  fallback: CompanyVars,
): CompanyVars {
  if (!company) return fallback;

  const address = [
    company.addressLine,
    company.addressNumber ? `nº ${company.addressNumber}` : null,
    company.complement,
    company.neighborhood,
    company.city && company.state
      ? `${company.city} - ${company.state}`
      : company.city,
  ]
    // A field typed with a trailing comma ("Rua Projetada,") would print ",,".
    .map((part) => (part ?? "").trim().replace(/[\s,;]+$/, ""))
    .filter(Boolean)
    .join(", ");

  return {
    legalName: pick(company.legalName, fallback.legalName),
    cnpj: pick(company.document && formatCnpj(company.document), fallback.cnpj),
    address: pick(address, fallback.address),
    zip: pick(company.zip, fallback.zip),
    representative: pick(company.representative, fallback.representative),
    city: pick(company.city, fallback.city),
  };
}
