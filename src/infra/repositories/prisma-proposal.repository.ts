import { type PrismaClient, type Prisma } from "@prisma/client";
import type { Proposal, ProposalStatus } from "@/core/proposals/proposal.entity";
import type {
  CreateProposalData,
  ProposalRepository,
} from "@/core/proposals/proposal.repository";

type Row = Prisma.ProposalGetPayload<Record<string, never>>;

function toEntity(row: Row): Proposal {
  return {
    id: row.id,
    leadId: row.leadId,
    recipientName: row.recipientName,
    recipientPhone: row.recipientPhone,
    recipientEmail: row.recipientEmail,
    templateId: row.templateId,
    templateVersion: row.templateVersion,
    vehicleId: row.vehicleId,
    selectedClauses: row.selectedClauses,
    renderedHtml: row.renderedHtml,
    variables: (row.variables as Record<string, unknown>) ?? {},
    documentId: row.documentId,
    status: row.status as ProposalStatus,
    rejectionReason: row.rejectionReason,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaProposalRepository implements ProposalRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateProposalData): Promise<Proposal> {
    const row = await this.db.proposal.create({
      data: {
        ...data,
        variables: data.variables as unknown as Prisma.InputJsonValue,
      },
    });
    return toEntity(row);
  }

  async findById(id: string): Promise<Proposal | null> {
    const row = await this.db.proposal.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findByIds(ids: string[]): Promise<Proposal[]> {
    const rows = await this.db.proposal.findMany({ where: { id: { in: ids } } });
    return rows.map(toEntity);
  }

  async listRecent(limit: number | null): Promise<Proposal[]> {
    const rows = await this.db.proposal.findMany({
      orderBy: { createdAt: "desc" },
      take: limit ?? undefined,
    });
    return rows.map(toEntity);
  }

  async setDocument(id: string, documentId: string): Promise<Proposal> {
    const row = await this.db.proposal.update({
      where: { id },
      data: { documentId },
    });
    return toEntity(row);
  }

  async attachToLead(id: string, leadId: string): Promise<Proposal> {
    const row = await this.db.proposal.update({
      where: { id },
      data: { leadId },
    });
    return toEntity(row);
  }

  async findByLeadId(leadId: string): Promise<Proposal[]> {
    const rows = await this.db.proposal.findMany({
      where: { leadId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async updateStatus(
    id: string,
    status: ProposalStatus,
    rejectionReason?: string | null,
  ): Promise<Proposal> {
    const row = await this.db.proposal.update({
      where: { id },
      data: {
        status,
        ...(rejectionReason !== undefined ? { rejectionReason } : {}),
      },
    });
    return toEntity(row);
  }

  async delete(id: string): Promise<void> {
    await this.db.proposal.delete({ where: { id } });
  }
}
