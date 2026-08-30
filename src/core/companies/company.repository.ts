import type { Company, UpdateCompanyInput } from "./company.entity";

export interface CompanyRepository {
  /** The single operating company (first row) — the tenant root for now. */
  getCurrent(): Promise<Company | null>;
  findBySlug(slug: string): Promise<Company | null>;
  update(id: string, data: UpdateCompanyInput): Promise<Company>;
}
