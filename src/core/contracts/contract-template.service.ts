import { NotFoundError } from "../shared/errors";
import { slugify } from "../shared/slug";
import {
  createContractTemplateSchema,
  type CreateContractTemplateInput,
} from "./contract-template.dto";
import type { ContractTemplate } from "./contract.entity";
import type { ContractTemplateRepository } from "./contract-template.repository";

/** CRUD for contract templates managed inside the platform. */
export class ContractTemplateService {
  constructor(private readonly repo: ContractTemplateRepository) {}

  list(): Promise<ContractTemplate[]> {
    return this.repo.list();
  }

  listActive(): Promise<ContractTemplate[]> {
    return this.repo.listActive();
  }

  async getById(id: string): Promise<ContractTemplate> {
    const tpl = await this.repo.findById(id);
    if (!tpl) throw new NotFoundError("ContractTemplate", id);
    return tpl;
  }

  async create(input: CreateContractTemplateInput): Promise<ContractTemplate> {
    const data = createContractTemplateSchema.parse(input);
    return this.repo.create({
      name: data.name,
      slug: slugify(data.name),
      bodyHtml: data.bodyHtml,
      caucaoClauses: data.caucaoClauses,
      version: 1,
      active: data.active,
    });
  }

  async update(
    id: string,
    input: CreateContractTemplateInput,
  ): Promise<ContractTemplate> {
    const data = createContractTemplateSchema.parse(input);
    const current = await this.getById(id);
    // Editing bumps the version so issued contracts keep their snapshot.
    return this.repo.update(id, {
      name: data.name,
      bodyHtml: data.bodyHtml,
      caucaoClauses: data.caucaoClauses,
      version: current.version + 1,
      active: data.active,
    });
  }

  async delete(id: string): Promise<void> {
    await this.getById(id);
    await this.repo.delete(id);
  }
}
