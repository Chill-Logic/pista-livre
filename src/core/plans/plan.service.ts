import { NotFoundError } from "../shared/errors";
import { slugify } from "../shared/slug";
import type { CompanyRepository } from "../companies/company.repository";
import { planSchema, type PlanInput } from "./plan.dto";
import type { Plan } from "./plan.entity";
import type { PlanRepository } from "./plan.repository";

/** CRUD dos planos comerciais. Slug é derivado do nome (nunca digitado). */
export class PlanService {
  constructor(
    private readonly repo: PlanRepository,
    private readonly companies: CompanyRepository,
  ) {}

  listAll(): Promise<Plan[]> {
    return this.repo.listAll();
  }

  listActive(): Promise<Plan[]> {
    return this.repo.listActive();
  }

  async getById(id: string): Promise<Plan> {
    const plan = await this.repo.findById(id);
    if (!plan) throw new NotFoundError("Plano", id);
    return plan;
  }

  /** Igual a `getById`, mas devolve null — usado onde o plano é opcional. */
  findById(id: string | null | undefined): Promise<Plan | null> {
    if (!id) return Promise.resolve(null);
    return this.repo.findById(id);
  }

  async create(input: PlanInput): Promise<Plan> {
    const data = planSchema.parse(input);
    const company = await this.companies.getCurrent();
    return this.repo.create({
      ...data,
      slug: await this.uniqueSlug(data.name),
      companyId: company?.id ?? null,
    });
  }

  async update(id: string, input: PlanInput): Promise<Plan> {
    const current = await this.getById(id);
    const data = planSchema.parse(input);
    const slug =
      data.name === current.name
        ? current.slug
        : await this.uniqueSlug(data.name, current.slug);
    return this.repo.update(id, { ...data, slug });
  }

  async delete(id: string): Promise<void> {
    await this.getById(id);
    await this.repo.delete(id);
  }

  /** Slug do nome, com sufixo numérico quando já existe outro plano igual. */
  private async uniqueSlug(name: string, keep?: string): Promise<string> {
    const base = slugify(name) || "plano";
    const taken = new Set(
      (await this.repo.listAll()).map((p) => p.slug).filter((s) => s !== keep),
    );
    if (!taken.has(base)) return base;
    for (let i = 2; i < 100; i += 1) {
      const candidate = `${base}-${i}`;
      if (!taken.has(candidate)) return candidate;
    }
    return `${base}-${Date.now()}`;
  }
}
