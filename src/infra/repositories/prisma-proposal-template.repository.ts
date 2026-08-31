import { Prisma, type PrismaClient } from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
import type {
  ProposalClause,
  ProposalTemplate,
} from "@/core/proposals/proposal.entity";
import type {
  CreateProposalTemplateData,
  ProposalTemplateRepository,
  UpdateProposalTemplateData,
} from "@/core/proposals/proposal.repository";

type Row = Prisma.ProposalTemplateGetPayload<Record<string, never>>;

function toEntity(row: Row): ProposalTemplate {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    bodyHtml: row.bodyHtml,
    clauses: (row.clauses as unknown as ProposalClause[]) ?? [],
    version: row.version,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const asJson = (v: ProposalClause[]) => v as unknown as Prisma.InputJsonValue;

export class PrismaProposalTemplateRepository
  implements ProposalTemplateRepository
{
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateProposalTemplateData): Promise<ProposalTemplate> {
    try {
      const row = await this.db.proposalTemplate.create({
        data: { ...data, clauses: asJson(data.clauses) },
      });
      return toEntity(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictError("Já existe um modelo com esse nome");
      }
      throw error;
    }
  }

  async findById(id: string): Promise<ProposalTemplate | null> {
    const row = await this.db.proposalTemplate.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findBySlug(slug: string): Promise<ProposalTemplate | null> {
    const row = await this.db.proposalTemplate.findUnique({ where: { slug } });
    return row ? toEntity(row) : null;
  }

  async list(): Promise<ProposalTemplate[]> {
    const rows = await this.db.proposalTemplate.findMany({
      orderBy: { name: "asc" },
    });
    return rows.map(toEntity);
  }

  async listActive(): Promise<ProposalTemplate[]> {
    const rows = await this.db.proposalTemplate.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
    });
    return rows.map(toEntity);
  }

  async update(
    id: string,
    data: UpdateProposalTemplateData,
  ): Promise<ProposalTemplate> {
    const row = await this.db.proposalTemplate.update({
      where: { id },
      data: { ...data, clauses: asJson(data.clauses) },
    });
    return toEntity(row);
  }

  async delete(id: string): Promise<void> {
    await this.db.proposalTemplate.delete({ where: { id } });
  }
}
