import type { CaucaoClauses, ContractTemplate } from "./contract.entity";

export interface CreateContractTemplateData {
  name: string;
  slug: string;
  bodyHtml: string;
  caucaoClauses: CaucaoClauses;
  version: number;
  active: boolean;
}

export type UpdateContractTemplateData = Omit<
  CreateContractTemplateData,
  "slug"
>;

export interface ContractTemplateRepository {
  create(data: CreateContractTemplateData): Promise<ContractTemplate>;
  findById(id: string): Promise<ContractTemplate | null>;
  findBySlug(slug: string): Promise<ContractTemplate | null>;
  list(): Promise<ContractTemplate[]>;
  listActive(): Promise<ContractTemplate[]>;
  update(id: string, data: UpdateContractTemplateData): Promise<ContractTemplate>;
  delete(id: string): Promise<void>;
}
