import type { PrismaClient, CampaignLink as Row } from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
import type {
  CampaignLink,
  CreateCampaignLinkInput,
} from "@/core/crm/campaign-link.entity";
import type { CampaignLinkRepository } from "@/core/crm/crm.repository";
import { Prisma } from "@prisma/client";

function toEntity(row: Row): CampaignLink {
  return {
    id: row.id,
    code: row.code,
    label: row.label,
    channel: row.channel,
    utmSource: row.utmSource,
    utmMedium: row.utmMedium,
    utmCampaign: row.utmCampaign,
    utmTerm: row.utmTerm,
    utmContent: row.utmContent,
    active: row.active,
    isTest: row.isTest,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaCampaignLinkRepository implements CampaignLinkRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(
    data: CreateCampaignLinkInput & { code: string; companyId: string | null },
  ): Promise<CampaignLink> {
    try {
      const row = await this.db.campaignLink.create({
        data: {
          companyId: data.companyId,
          code: data.code,
          label: data.label,
          channel: data.channel,
          utmSource: data.utmSource,
          utmMedium: data.utmMedium,
          utmCampaign: data.utmCampaign,
          utmTerm: data.utmTerm ?? null,
          utmContent: data.utmContent ?? null,
          isTest: data.isTest ?? false,
        },
      });
      return toEntity(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictError("Código de link já existe, tente de novo");
      }
      throw error;
    }
  }

  async listAll(): Promise<CampaignLink[]> {
    const rows = await this.db.campaignLink.findMany({
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async findByCode(code: string): Promise<CampaignLink | null> {
    const row = await this.db.campaignLink.findUnique({ where: { code } });
    return row ? toEntity(row) : null;
  }

  async findById(id: string): Promise<CampaignLink | null> {
    const row = await this.db.campaignLink.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async delete(id: string): Promise<void> {
    // Desvincula os leads antes de apagar (o FK impediria o delete). A
    // atribuição por origem mora no próprio lead (firstUtm*), então nada de
    // métrica se perde — só o vínculo direto com o link.
    await this.db.$transaction([
      this.db.lead.updateMany({
        where: { campaignLinkId: id },
        data: { campaignLinkId: null },
      }),
      this.db.campaignLink.delete({ where: { id } }),
    ]);
  }
}
