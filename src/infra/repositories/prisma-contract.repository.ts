import { Prisma, type PrismaClient } from "@prisma/client";
import type { Contract, ContractStatus } from "@/core/contracts/contract.entity";
import type {
  ContractRepository,
  CreateContractData,
} from "@/core/contracts/contract.repository";

type Row = Prisma.ContractGetPayload<Record<string, never>>;

function toEntity(row: Row): Contract {
  return {
    id: row.id,
    rentalId: row.rentalId,
    templateId: row.templateId,
    templateVersion: row.templateVersion,
    renderedHtml: row.renderedHtml,
    variables: (row.variables as Record<string, unknown>) ?? {},
    documentId: row.documentId,
    status: row.status as ContractStatus,
    provider: row.provider,
    externalId: row.externalId,
    signUrl: row.signUrl,
    signedAt: row.signedAt,
    generatedByUserId: row.generatedByUserId,
    reviewedByUserId: row.reviewedByUserId,
    reviewedAt: row.reviewedAt,
    reviewWarnings: Array.isArray(row.reviewWarnings) ? (row.reviewWarnings as string[]) : [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaContractRepository implements ContractRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateContractData): Promise<Contract> {
    const row = await this.db.contract.create({
      data: {
        ...data,
        variables: data.variables as unknown as Prisma.InputJsonValue,
        reviewWarnings: (data.reviewWarnings ?? []) as unknown as Prisma.InputJsonValue,
      },
    });
    return toEntity(row);
  }

  async findById(id: string): Promise<Contract | null> {
    const row = await this.db.contract.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findByRentalId(rentalId: string): Promise<Contract[]> {
    const rows = await this.db.contract.findMany({
      where: { rentalId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async findByExternalId(externalId: string): Promise<Contract | null> {
    const row = await this.db.contract.findFirst({ where: { externalId } });
    return row ? toEntity(row) : null;
  }

  async findByDocumentId(documentId: string): Promise<Contract | null> {
    const row = await this.db.contract.findFirst({ where: { documentId } });
    return row ? toEntity(row) : null;
  }

  async setSignature(
    id: string,
    data: { provider: string; externalId: string; signUrl: string | null },
  ): Promise<Contract> {
    const row = await this.db.contract.update({
      where: { id },
      data: { ...data, status: "SENT" },
    });
    return toEntity(row);
  }

  async markSigned(id: string, signedAt: Date): Promise<Contract> {
    const row = await this.db.contract.update({
      where: { id },
      data: { status: "SIGNED", signedAt },
    });
    return toEntity(row);
  }

  async delete(id: string): Promise<void> {
    await this.db.contract.delete({ where: { id } });
  }
}
