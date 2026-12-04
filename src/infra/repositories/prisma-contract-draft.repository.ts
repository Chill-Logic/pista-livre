import { Prisma, type PrismaClient } from "@prisma/client";
import {
  asDraftVia,
  type ContractDraft,
  type ContractDraftRevision,
} from "@/core/contract-drafts/contract-draft.entity";
import type { ContractDraftRepository, ContractDraftWrite } from "@/core/contract-drafts/contract-draft.repository";

type Row = Prisma.ContractDraftGetPayload<Record<string, never>>;

function toEntity(row: Row): ContractDraft {
  return {
    id: row.id,
    rentalId: row.rentalId,
    templateId: row.templateId,
    partnerContractId: row.partnerContractId,
    partnerInstrumentId: row.partnerInstrumentId,
    html: row.html,
    version: row.version,
    updatedVia: asDraftVia(row.updatedVia),
    updatedByUserId: row.updatedByUserId,
    history: Array.isArray(row.history) ? (row.history as unknown as ContractDraftRevision[]) : [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const history = (value: ContractDraftRevision[]) => value as unknown as Prisma.InputJsonValue;

export class PrismaContractDraftRepository implements ContractDraftRepository {
  constructor(private readonly db: PrismaClient) {}

  async findById(id: string): Promise<ContractDraft | null> {
    const row = await this.db.contractDraft.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findByRentalTemplate(rentalId: string, templateId: string): Promise<ContractDraft | null> {
    const row = await this.db.contractDraft.findUnique({ where: { rentalId_templateId: { rentalId, templateId } } });
    return row ? toEntity(row) : null;
  }

  async createOrGet(rentalId: string, templateId: string, data: ContractDraftWrite): Promise<ContractDraft> {
    try {
      const row = await this.db.contractDraft.create({
        data: {
          rentalId,
          templateId,
          html: data.html,
          updatedVia: data.via,
          updatedByUserId: data.userId,
          history: history(data.history),
        },
      });
      return toEntity(row);
    } catch (error) {
      // Two screens opened it at once: the first one wins, both get it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const row = await this.db.contractDraft.findUniqueOrThrow({
          where: { rentalId_templateId: { rentalId, templateId } },
        });
        return toEntity(row);
      }
      throw error;
    }
  }

  async saveIfVersion(id: string, expectedVersion: number, data: ContractDraftWrite): Promise<ContractDraft | null> {
    const { count } = await this.db.contractDraft.updateMany({
      where: { id, version: expectedVersion },
      data: {
        html: data.html,
        version: { increment: 1 },
        updatedVia: data.via,
        updatedByUserId: data.userId,
        history: history(data.history),
      },
    });
    return count === 1 ? this.findById(id) : null;
  }

  async findByRental(rentalId: string): Promise<ContractDraft[]> {
    const rows = await this.db.contractDraft.findMany({ where: { rentalId } });
    return rows.map(toEntity);
  }

  async deleteByRental(rentalId: string): Promise<void> {
    await this.db.contractDraft.deleteMany({ where: { rentalId } });
  }

  async findByPartnerContract(partnerContractId: string): Promise<ContractDraft | null> {
    const row = await this.db.contractDraft.findUnique({ where: { partnerContractId } });
    return row ? toEntity(row) : null;
  }

  async createOrGetForPartnerContract(partnerContractId: string, data: ContractDraftWrite): Promise<ContractDraft> {
    try {
      const row = await this.db.contractDraft.create({
        data: {
          partnerContractId,
          html: data.html,
          updatedVia: data.via,
          updatedByUserId: data.userId,
          history: history(data.history),
        },
      });
      return toEntity(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return toEntity(await this.db.contractDraft.findUniqueOrThrow({ where: { partnerContractId } }));
      }
      throw error;
    }
  }

  async findByPartnerInstrument(partnerInstrumentId: string): Promise<ContractDraft | null> {
    const row = await this.db.contractDraft.findUnique({ where: { partnerInstrumentId } });
    return row ? toEntity(row) : null;
  }

  async createOrGetForPartnerInstrument(partnerInstrumentId: string, data: ContractDraftWrite): Promise<ContractDraft> {
    try {
      const row = await this.db.contractDraft.create({
        data: {
          partnerInstrumentId,
          html: data.html,
          updatedVia: data.via,
          updatedByUserId: data.userId,
          history: history(data.history),
        },
      });
      return toEntity(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return toEntity(await this.db.contractDraft.findUniqueOrThrow({ where: { partnerInstrumentId } }));
      }
      throw error;
    }
  }
}
