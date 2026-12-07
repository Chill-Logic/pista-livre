import { Prisma, type PrismaClient } from "@prisma/client";
import {
  DISCARD_REASONS,
  LEAD_STATUSES,
  type CreateLeadInput,
  type Lead,
  type LeadStatus,
  type LeadTouch,
} from "@/core/crm/lead.entity";
import type {
  LeadRepository,
  LeadSourceStat,
} from "@/core/crm/crm.repository";

/** Funnel metrics: no sandbox, no lead discarded as invalid/duplicate. */
const FUNNEL_WHERE: Prisma.LeadWhereInput = {
  isTest: false,
  NOT: { status: "LOST", lostReasons: { hasSome: [...DISCARD_REASONS] } },
};

const withRefs = {
  desiredModel: { select: { name: true, brand: { select: { name: true } } } },
  campaignLink: { select: { label: true } },
  reopenedFrom: { select: { name: true } },
} satisfies Prisma.LeadInclude;

type Row = Prisma.LeadGetPayload<{ include: typeof withRefs }>;

function toEntity(row: Row): Lead {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    desiredModelId: row.desiredModelId,
    desiredVehicle: row.desiredVehicle,
    status: row.status as LeadStatus,
    isTest: row.isTest,
    lostReasons: row.lostReasons,
    lostReason: row.lostReason,
    reopenedFromId: row.reopenedFromId,
    reopenReason: row.reopenReason,
    notes: row.notes,
    campaignLinkId: row.campaignLinkId,
    customerId: row.customerId,
    workApps: row.workApps,
    appsExperience: row.appsExperience,
    incomeType: row.incomeType,
    wantsOwnVehicle: row.wantsOwnVehicle,
    interestedPlanId: row.interestedPlanId,
    qualifiedAt: row.qualifiedAt,
    first: {
      utmSource: row.firstUtmSource,
      utmMedium: row.firstUtmMedium,
      utmCampaign: row.firstUtmCampaign,
      utmTerm: row.firstUtmTerm,
      utmContent: row.firstUtmContent,
      referrer: row.firstReferrer,
      landing: row.firstLanding,
      touchAt: row.firstTouchAt,
    },
    last: {
      utmSource: row.lastUtmSource,
      utmMedium: row.lastUtmMedium,
      utmCampaign: row.lastUtmCampaign,
      utmTerm: row.lastUtmTerm,
      utmContent: row.lastUtmContent,
      referrer: row.lastReferrer,
      landing: row.lastLanding,
      touchAt: row.lastTouchAt,
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    desiredModelName: row.desiredModel
      ? `${row.desiredModel.brand.name} ${row.desiredModel.name}`
      : null,
    campaignLabel: row.campaignLink?.label ?? null,
    reopenedFromName: row.reopenedFrom?.name ?? null,
  };
}

export class PrismaLeadRepository implements LeadRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(
    data: CreateLeadInput & { companyId: string | null },
  ): Promise<Lead> {
    const row = await this.db.lead.create({
      data: {
        companyId: data.companyId,
        name: data.name,
        phone: data.phone,
        email: data.email ?? null,
        desiredModelId: data.desiredModelId ?? null,
        desiredVehicle: data.desiredVehicle ?? null,
        campaignLinkId: data.campaignLinkId ?? null,
        isTest: data.isTest ?? false,
        reopenedFromId: data.reopenedFromId ?? null,
        reopenReason: data.reopenReason ?? null,
        firstUtmSource: data.first.utmSource ?? null,
        firstUtmMedium: data.first.utmMedium ?? null,
        firstUtmCampaign: data.first.utmCampaign ?? null,
        firstUtmTerm: data.first.utmTerm ?? null,
        firstUtmContent: data.first.utmContent ?? null,
        firstReferrer: data.first.referrer ?? null,
        firstLanding: data.first.landing ?? null,
        firstTouchAt: data.first.touchAt ?? null,
        lastUtmSource: data.last.utmSource ?? null,
        lastUtmMedium: data.last.utmMedium ?? null,
        lastUtmCampaign: data.last.utmCampaign ?? null,
        lastUtmTerm: data.last.utmTerm ?? null,
        lastUtmContent: data.last.utmContent ?? null,
        lastReferrer: data.last.referrer ?? null,
        lastLanding: data.last.landing ?? null,
        lastTouchAt: data.last.touchAt ?? null,
      },
      include: withRefs,
    });
    return toEntity(row);
  }

  async listAll(): Promise<Lead[]> {
    const rows = await this.db.lead.findMany({
      include: withRefs,
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async findByIds(ids: string[]): Promise<Lead[]> {
    if (!ids.length) return [];
    const rows = await this.db.lead.findMany({
      where: { id: { in: ids } },
      include: withRefs,
    });
    return rows.map(toEntity);
  }

  async findById(id: string): Promise<Lead | null> {
    const row = await this.db.lead.findUnique({
      where: { id },
      include: withRefs,
    });
    return row ? toEntity(row) : null;
  }

  async findByCustomerId(customerId: string): Promise<Lead | null> {
    const row = await this.db.lead.findFirst({
      where: { customerId },
      orderBy: { createdAt: "desc" },
      include: withRefs,
    });
    return row ? toEntity(row) : null;
  }

  async updateStatus(id: string, status: LeadStatus): Promise<Lead> {
    const row = await this.db.lead.update({
      where: { id },
      data: { status },
      include: withRefs,
    });
    return toEntity(row);
  }

  async update(
    id: string,
    data: {
      notes?: string | null;
      customerId?: string | null;
      lostReason?: string | null;
      lostReasons?: string[];
      workApps?: string[];
      appsExperience?: string | null;
      incomeType?: string | null;
      wantsOwnVehicle?: boolean | null;
      interestedPlanId?: string | null;
      qualifiedAt?: Date | null;
      email?: string | null;
      desiredModelId?: string | null;
      desiredVehicle?: string | null;
      last?: LeadTouch;
    },
  ): Promise<Lead> {
    const row = await this.db.lead.update({
      where: { id },
      data: {
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.customerId !== undefined ? { customerId: data.customerId } : {}),
        ...(data.lostReason !== undefined ? { lostReason: data.lostReason } : {}),
        ...(data.lostReasons !== undefined ? { lostReasons: data.lostReasons } : {}),
        ...(data.workApps !== undefined ? { workApps: data.workApps } : {}),
        ...(data.appsExperience !== undefined
          ? { appsExperience: data.appsExperience }
          : {}),
        ...(data.incomeType !== undefined ? { incomeType: data.incomeType } : {}),
        ...(data.wantsOwnVehicle !== undefined
          ? { wantsOwnVehicle: data.wantsOwnVehicle }
          : {}),
        ...(data.interestedPlanId !== undefined
          ? { interestedPlanId: data.interestedPlanId }
          : {}),
        ...(data.qualifiedAt !== undefined ? { qualifiedAt: data.qualifiedAt } : {}),
        ...(data.email !== undefined ? { email: data.email } : {}),
        ...(data.desiredModelId !== undefined ? { desiredModelId: data.desiredModelId } : {}),
        ...(data.desiredVehicle !== undefined ? { desiredVehicle: data.desiredVehicle } : {}),
        ...(data.last
          ? {
              lastUtmSource: data.last.utmSource,
              lastUtmMedium: data.last.utmMedium,
              lastUtmCampaign: data.last.utmCampaign,
              lastUtmTerm: data.last.utmTerm,
              lastUtmContent: data.last.utmContent,
              lastReferrer: data.last.referrer,
              lastLanding: data.last.landing,
              lastTouchAt: data.last.touchAt,
            }
          : {}),
      },
      include: withRefs,
    });
    return toEntity(row);
  }

  async delete(id: string): Promise<void> {
    await this.db.lead.delete({ where: { id } });
  }

  async deleteAllTest(): Promise<number> {
    // Activities cascatam (onDelete: Cascade no schema). Cópias reabertas de um
    // lead de teste herdam isTest, então caem juntas — sem FK órfão.
    const { count } = await this.db.lead.deleteMany({
      where: { isTest: true },
    });
    return count;
  }

  async countByStatus(): Promise<Record<LeadStatus, number>> {
    const grouped = await this.db.lead.groupBy({
      by: ["status"],
      where: FUNNEL_WHERE, // métricas excluem sandbox e descartados
      _count: { _all: true },
    });
    const out = Object.fromEntries(
      LEAD_STATUSES.map((s) => [s, 0]),
    ) as Record<LeadStatus, number>;
    for (const g of grouped) out[g.status as LeadStatus] = g._count._all;
    return out;
  }

  async statsBySource(): Promise<LeadSourceStat[]> {
    // Volume modesto no início — agrega em memória por first-touch source.
    const rows = await this.db.lead.findMany({
      where: FUNNEL_WHERE, // métricas excluem sandbox e descartados
      select: { firstUtmSource: true, status: true },
    });
    const map = new Map<string, { total: number; won: number }>();
    for (const r of rows) {
      const source = r.firstUtmSource || "direto";
      const acc = map.get(source) ?? { total: 0, won: 0 };
      acc.total += 1;
      if (r.status === "WON") acc.won += 1;
      map.set(source, acc);
    }
    return [...map.entries()]
      .map(([source, v]) => ({ source, ...v }))
      .sort((a, b) => b.total - a.total);
  }

  countDiscarded(): Promise<number> {
    return this.db.lead.count({
      where: { isTest: false, status: "LOST", lostReasons: { hasSome: [...DISCARD_REASONS] } },
    });
  }

  async lostReasonStats(): Promise<{ code: string; count: number }[]> {
    const rows = await this.db.lead.findMany({
      where: { status: "LOST", isTest: false },
      select: { lostReasons: true },
    });
    const map = new Map<string, number>();
    for (const r of rows) {
      for (const code of r.lostReasons) {
        map.set(code, (map.get(code) ?? 0) + 1);
      }
    }
    return [...map.entries()]
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count);
  }
}
