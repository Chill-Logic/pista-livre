import type { PrismaClient, LeadActivity as Row } from "@prisma/client";
import type {
  LeadActivity,
  LeadActivityType,
} from "@/core/crm/lead.entity";
import type { LeadActivityRepository } from "@/core/crm/crm.repository";

function toEntity(row: Row, createdByName: string | null = null): LeadActivity {
  return {
    id: row.id,
    leadId: row.leadId,
    type: row.type as LeadActivityType,
    note: row.note,
    createdByUserId: row.createdByUserId,
    createdByName,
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
    return this.withStaffNames(rows);
  }

  async findByIds(ids: string[]): Promise<LeadActivity[]> {
    if (!ids.length) return [];
    const rows = await this.db.leadActivity.findMany({
      where: { id: { in: ids } },
      orderBy: { createdAt: "desc" },
    });
    return this.withStaffNames(rows);
  }

  /** Resolve o nome do staff (elo fino — sem @relation) numa consulta só. */
  private async withStaffNames(rows: Row[]): Promise<LeadActivity[]> {
    const userIds = [
      ...new Set(rows.map((r) => r.createdByUserId).filter(Boolean)),
    ] as string[];
    const users = userIds.length
      ? await this.db.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true },
        })
      : [];
    const nameById = new Map(users.map((u) => [u.id, u.name]));
    return rows.map((r) =>
      toEntity(r, r.createdByUserId ? (nameById.get(r.createdByUserId) ?? null) : null),
    );
  }
}
