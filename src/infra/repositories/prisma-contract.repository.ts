import { Prisma, type PrismaClient } from "@prisma/client";
import type { Contract, ContractKind, ContractStatus, StoredAiReview } from "@/core/contracts/contract.entity";
import type {
  ContractRepository,
  CreateContractData,
} from "@/core/contracts/contract.repository";

type Row = Prisma.ContractGetPayload<Record<string, never>>;

function readAiReview(value: unknown): StoredAiReview | null {
  return value && typeof value === "object" ? (value as StoredAiReview) : null;
}

function toEntity(row: Row): Contract {
  return {
    id: row.id,
    rentalId: row.rentalId,
    templateId: row.templateId,
    templateVersion: row.templateVersion,
    renderedHtml: row.renderedHtml,
    variables: (row.variables as Record<string, unknown>) ?? {},
    documentId: row.documentId,
    kind: row.kind as ContractKind,
    status: row.status as ContractStatus,
    signedAt: row.signedAt,
    revokedAt: row.revokedAt,
    generatedByUserId: row.generatedByUserId,
    reviewedByUserId: row.reviewedByUserId,
    reviewedAt: row.reviewedAt,
    reviewWarnings: Array.isArray(row.reviewWarnings) ? (row.reviewWarnings as string[]) : [],
    aiReview: readAiReview((row as Row & { aiReview?: unknown }).aiReview),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaContractRepository implements ContractRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateContractData): Promise<Contract> {
    const { aiReview, ...rest } = data;
    const row = await this.db.contract.create({
      data: {
        ...rest,
        variables: data.variables as unknown as Prisma.InputJsonValue,
        reviewWarnings: (data.reviewWarnings ?? []) as unknown as Prisma.InputJsonValue,
        ...(aiReview ? { aiReview: aiReview as unknown as Prisma.InputJsonValue } : {}),
      } as Prisma.ContractUncheckedCreateInput,
    });
    return toEntity(row);
  }

  async setAiReview(id: string, review: StoredAiReview): Promise<Contract> {
    const row = await this.db.contract.update({
      where: { id },
      data: { aiReview: review as unknown as Prisma.InputJsonValue } as Prisma.ContractUncheckedUpdateInput,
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

  async findByDocumentId(documentId: string): Promise<Contract | null> {
    const row = await this.db.contract.findFirst({ where: { documentId } });
    return row ? toEntity(row) : null;
  }

  async markSigned(id: string, signedAt: Date): Promise<Contract> {
    const row = await this.db.contract.update({
      where: { id },
      data: { status: "SIGNED", signedAt },
    });
    return toEntity(row);
  }

  async revokePreviousOfSameKind(contract: Contract, at: Date): Promise<number> {
    // Only the rental contract is reissued; a standalone term never replaces it.
    if (contract.kind !== "RENTAL") return 0;
    const { count } = await this.db.contract.updateMany({
      where: { rentalId: contract.rentalId, id: { not: contract.id }, kind: "RENTAL", status: "SIGNED" },
      data: { status: "REVOKED", revokedAt: at, revokedByContractId: contract.id },
    });
    return count;
  }

  async delete(id: string): Promise<void> {
    await this.db.contract.delete({ where: { id } });
  }
}
