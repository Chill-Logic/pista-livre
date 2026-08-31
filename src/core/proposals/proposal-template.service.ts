import { NotFoundError, ValidationError } from "../shared/errors";
import { slugify } from "../shared/slug";
import {
  createProposalTemplateSchema,
  type CreateProposalTemplateInput,
} from "./proposal.dto";
import type { ProposalTemplate } from "./proposal.entity";
import type { ProposalTemplateRepository } from "./proposal.repository";

/** CRUD dos modelos de proposta (minuta) gerenciados na plataforma. */
export class ProposalTemplateService {
  constructor(private readonly repo: ProposalTemplateRepository) {}

  list(): Promise<ProposalTemplate[]> {
    return this.repo.list();
  }

  listActive(): Promise<ProposalTemplate[]> {
    return this.repo.listActive();
  }

  async getById(id: string): Promise<ProposalTemplate> {
    const tpl = await this.repo.findById(id);
    if (!tpl) throw new NotFoundError("ProposalTemplate", id);
    return tpl;
  }

  private ensureUniqueKeys(clauses: { key: string }[]): void {
    const keys = clauses.map((c) => c.key);
    if (new Set(keys).size !== keys.length) {
      throw new ValidationError("As cláusulas têm chaves (key) repetidas");
    }
  }

  async create(input: CreateProposalTemplateInput): Promise<ProposalTemplate> {
    const data = createProposalTemplateSchema.parse(input);
    this.ensureUniqueKeys(data.clauses);
    return this.repo.create({
      name: data.name,
      slug: slugify(data.name),
      bodyHtml: data.bodyHtml,
      clauses: data.clauses,
      version: 1,
      active: data.active,
    });
  }

  async update(
    id: string,
    input: CreateProposalTemplateInput,
  ): Promise<ProposalTemplate> {
    const data = createProposalTemplateSchema.parse(input);
    this.ensureUniqueKeys(data.clauses);
    const current = await this.getById(id);
    // Editar sobe a versão para as propostas já emitidas manterem o snapshot.
    return this.repo.update(id, {
      name: data.name,
      bodyHtml: data.bodyHtml,
      clauses: data.clauses,
      version: current.version + 1,
      active: data.active,
    });
  }

  async delete(id: string): Promise<void> {
    await this.getById(id);
    await this.repo.delete(id);
  }
}
