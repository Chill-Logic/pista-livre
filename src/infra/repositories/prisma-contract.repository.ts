import { Prisma, type PrismaClient } from "@prisma/client";
import type { Contract, ContractStatus, StoredAiReview } from "@/core/contracts/contract.entity";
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
    status: row.status as ContractStatus,
    provider: row.provider,
    externalId: row.externalId,
    signUrl: row.signUrl,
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

  async revokePreviousOfSameKind(contract: Contract, at: Date): Promise<number> {
    const rows = await this.db.contract.findMany({
      where: { rentalId: contract.rentalId },
      select: { id: true, status: true, documentId: true },
    });
    const docIds = rows.map((r) => r.documentId).filter((id): id is string => Boolean(id));
    const docs = await this.db.document.findMany({
      where: { id: { in: docIds } },
      select: { id: true, category: { select: { slug: true } } },
    });
    const slugOf = new Map(docs.map((d) => [d.id, d.category?.slug ?? null]));
    const kind = (documentId: string | null) => contractKind(documentId ? slugOf.get(documentId) ?? null : null);
    const mine = kind(contract.documentId);
    const others = rows.filter(
      (r) => r.id !== contract.id && r.status === "SIGNED" && kind(r.documentId) === mine,
    );
    if (!others.length) return 0;
    await this.db.contract.updateMany({
      where: { id: { in: others.map((r) => r.id) } },
      data: { status: "REVOKED", revokedAt: at, revokedByContractId: contract.id },
    });
    return others.length;
  }

  async delete(id: string): Promise<void> {
    await this.db.contract.delete({ where: { id } });
  }
}

/**
 * The kind of a contract by its document type. Everything the system
 * generated so far is the RENTAL contract ("Contrato", "Contrato de Locação",
 * or no type); any other type ("Termo de acordo"…) is its own kind, signed or
 * not ("-assinado" is the same kind).
 */
function contractKind(slug: string | null): string {
  if (!slug) return "locacao";
  const base = slug.replace(/-assinado$/, "");
  return base === "contrato" || base === "contrato-de-locacao" ? "locacao" : base;
}
