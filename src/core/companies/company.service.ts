import { NotFoundError, ValidationError } from "../shared/errors";
import { isValidCnpj, normalizeCnpj } from "../shared/cnpj";
import type { Company, UpdateCompanyInput } from "./company.entity";
import type { CompanyRepository } from "./company.repository";

/**
 * Normaliza o WhatsApp para o formato que o wa.me exige: só dígitos, com DDI.
 * Número brasileiro digitado sem o 55 (10 ou 11 dígitos) ganha o 55 — é o que o
 * usuário digita na prática. Vazio vira null (o link some da UI).
 */
export function normalizeWhatsapp(value: string | null): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) return null;
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
}

/**
 * Company use-cases. Today there is a single company (the tenant root), seeded
 * at boot; `getCurrent` returns it. Kept small — multi-tenant resolution (by
 * slug/session) can grow here without touching callers.
 */
export class CompanyService {
  constructor(private readonly repo: CompanyRepository) {}

  /** The operating company. Throws if the seed hasn't run (should never happen). */
  async getCurrent(): Promise<Company> {
    const company = await this.repo.getCurrent();
    if (!company) throw new NotFoundError("Company");
    return company;
  }

  getBySlug(slug: string): Promise<Company | null> {
    return this.repo.findBySlug(slug);
  }

  async update(id: string, input: UpdateCompanyInput): Promise<Company> {
    const legalName = input.legalName.trim();
    const tradeName = input.tradeName.trim();
    // Aceita CNPJ legado (numérico) e o novo alfanumérico; guarda normalizado
    // (14 chars, sem máscara) p/ a unicidade ser estável.
    const document = normalizeCnpj(input.document);
    if (!legalName) throw new ValidationError("Informe a razão social");
    if (!tradeName) throw new ValidationError("Informe o nome fantasia");
    if (!isValidCnpj(document)) throw new ValidationError("CNPJ inválido");
    return this.repo.update(id, {
      ...input,
      legalName,
      tradeName,
      document,
      whatsapp: normalizeWhatsapp(input.whatsapp),
      pixKey: input.pixKey?.trim() ? input.pixKey.trim().slice(0, 140) : null,
    });
  }
}
