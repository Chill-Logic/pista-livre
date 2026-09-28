import type { PrismaClient, Plan as Row } from "@prisma/client";
import type { Plan } from "@/core/plans/plan.entity";
import type { PlanData } from "@/core/plans/plan.dto";
import type { CreatePlanData, PlanRepository } from "@/core/plans/plan.repository";

function toEntity(row: Row): Plan {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    rate: row.rate.toNumber(),
    ratePeriod: row.ratePeriod,
    durationMonths: row.durationMonths,
    renewable: row.renewable,
    noFidelity: row.noFidelity,
    ownershipAtEnd: row.ownershipAtEnd,
    highlights: row.highlights,
    active: row.active,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Ordem de exibição: sortOrder primeiro, nome como desempate. */
const ORDER = [{ sortOrder: "asc" as const }, { name: "asc" as const }];

export class PrismaPlanRepository implements PlanRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreatePlanData): Promise<Plan> {
    const row = await this.db.plan.create({ data });
    return toEntity(row);
  }

  async update(id: string, data: PlanData & { slug: string }): Promise<Plan> {
    const row = await this.db.plan.update({ where: { id }, data });
    return toEntity(row);
  }

  async findById(id: string): Promise<Plan | null> {
    const row = await this.db.plan.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async listAll(): Promise<Plan[]> {
    const rows = await this.db.plan.findMany({ orderBy: ORDER });
    return rows.map(toEntity);
  }

  async listActive(): Promise<Plan[]> {
    const rows = await this.db.plan.findMany({
      where: { active: true },
      orderBy: ORDER,
    });
    return rows.map(toEntity);
  }

  async delete(id: string): Promise<void> {
    await this.db.plan.delete({ where: { id } });
  }

  countAll(): Promise<number> {
    return this.db.plan.count();
  }
}
