import type { PrismaClient, LeadActivity as Row } from "@prisma/client";
import type {
  LeadActivity,
  LeadActivityType,
} from "@/core/crm/lead.entity";
import type { LeadActivityRepository } from "@/core/crm/crm.repository";

function toEntity(row: Row): LeadActivity {
  return {
    id: row.id,
    leadId: row.leadId,
    type: row.type as LeadActivityType,
    note: row.note,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
  };
}

export class PrismaLeadActivityRepository implements LeadActivityRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: {
    leadId: string;
    type: LeadActivityType;
    note: string | null;
    createdByUserId: string | null;
  }): Promise<LeadActivity> {
    const row = await this.db.leadActivity.create({ data });
    return toEntity(row);
  }

  async listByLead(leadId: string): Promise<LeadActivity[]> {
    const rows = await this.db.leadActivity.findMany({
      where: { leadId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }
}
