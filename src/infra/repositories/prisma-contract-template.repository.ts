import { Prisma, type PrismaClient } from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
import type {
  CaucaoClauses,
  ContractTemplate,
} from "@/core/contracts/contract.entity";
import type {
  ContractTemplateRepository,
  CreateContractTemplateData,
  UpdateContractTemplateData,
} from "@/core/contracts/contract-template.repository";

type Row = Prisma.ContractTemplateGetPayload<Record<string, never>>;

function toEntity(row: Row): ContractTemplate {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    bodyHtml: row.bodyHtml,
    caucaoClauses: (row.caucaoClauses as CaucaoClauses) ?? {},
    version: row.version,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const asJson = (v: CaucaoClauses) => v as unknown as Prisma.InputJsonValue;

export class PrismaContractTemplateRepository
  implements ContractTemplateRepository
{
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateContractTemplateData): Promise<ContractTemplate> {
    try {
      const row = await this.db.contractTemplate.create({
        data: { ...data, caucaoClauses: asJson(data.caucaoClauses) },
      });
      return toEntity(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const message = "Já existe um modelo com esse nome";
        throw new ConflictError(message, { name: message });
      }
      throw error;
    }
  }

  async findById(id: string): Promise<ContractTemplate | null> {
    const row = await this.db.contractTemplate.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findBySlug(slug: string): Promise<ContractTemplate | null> {
    const row = await this.db.contractTemplate.findUnique({ where: { slug } });
    return row ? toEntity(row) : null;
  }

  async list(): Promise<ContractTemplate[]> {
    const rows = await this.db.contractTemplate.findMany({
      orderBy: { name: "asc" },
    });
    return rows.map(toEntity);
  }

  async listActive(): Promise<ContractTemplate[]> {
    const rows = await this.db.contractTemplate.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
    });
    return rows.map(toEntity);
  }

  async update(
    id: string,
    data: UpdateContractTemplateData,
  ): Promise<ContractTemplate> {
    const row = await this.db.contractTemplate.update({
      where: { id },
      data: { ...data, caucaoClauses: asJson(data.caucaoClauses) },
    });
    return toEntity(row);
  }

  async delete(id: string): Promise<void> {
    await this.db.contractTemplate.delete({ where: { id } });
  }
}
