import { NotFoundError, ValidationError } from "../shared/errors";
import { onlyDigits } from "../shared/cpf";
import type { Company, UpdateCompanyInput } from "./company.entity";
import type { CompanyRepository } from "./company.repository";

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
    if (!company) throw new NotFoundError("Empresa");
    return company;
  }

  getBySlug(slug: string): Promise<Company | null> {
    return this.repo.findBySlug(slug);
  }

  async update(id: string, input: UpdateCompanyInput): Promise<Company> {
    const legalName = input.legalName.trim();
    const tradeName = input.tradeName.trim();
    const document = input.document.trim();
    if (!legalName) throw new ValidationError("Informe a razão social");
    if (!tradeName) throw new ValidationError("Informe o nome fantasia");
    if (onlyDigits(document).length !== 14) {
      throw new ValidationError("CNPJ inválido");
    }
    return this.repo.update(id, { ...input, legalName, tradeName, document });
  }
}
