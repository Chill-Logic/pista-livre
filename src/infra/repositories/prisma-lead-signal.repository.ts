import { Prisma, type PrismaClient, type LeadSignal as LeadSignalRow } from "@prisma/client";
import type {
  ClientSignals,
  CreateLeadSignalInput,
  LeadSignal,
  LeadSignalRepository,
  NetworkInfo,
} from "@/core/crm/lead-signal.entity";

function toEntity(row: LeadSignalRow): LeadSignal {
  return {
    id: row.id,
    leadId: row.leadId,
    event: row.event,
    channel: row.channel,
    ip: row.ip,
    network: (row.network as NetworkInfo | null) ?? null,
    userAgent: row.userAgent,
    acceptLanguage: row.acceptLanguage,
    client: (row.client as ClientSignals | null) ?? null,
    visitorId: row.visitorId,
    deviceHash: row.deviceHash,
    anonymizedAt: row.anonymizedAt,
    createdAt: row.createdAt,
  };
}

const json = (value: unknown) =>
  value == null ? Prisma.DbNull : (value as Prisma.InputJsonValue);

export class PrismaLeadSignalRepository implements LeadSignalRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateLeadSignalInput): Promise<LeadSignal> {
    const row = await this.db.leadSignal.create({
      data: {
        leadId: data.leadId,
        event: data.event,
        channel: data.channel,
        ip: data.ip,
        network: json(data.network),
        userAgent: data.userAgent,
        acceptLanguage: data.acceptLanguage,
        client: json(data.client),
        visitorId: data.client?.visitorId?.slice(0, 64) ?? null,
        deviceHash: data.client?.deviceHash?.slice(0, 128) ?? null,
      },
    });
    return toEntity(row);
  }

  async list(leadIds?: string[]): Promise<LeadSignal[]> {
    const rows = await this.db.leadSignal.findMany({
      where: leadIds ? { leadId: { in: leadIds } } : undefined,
      orderBy: { createdAt: "asc" },
    });
    return rows.map(toEntity);
  }
}
