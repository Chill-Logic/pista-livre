import type { PrismaClient } from "@prisma/client";
import type { AiUsageRecord } from "@/core/ai-usage/ai-usage.entity";
import type { AiUsageRepository } from "@/core/ai-usage/ai-usage.repository";

export class PrismaAiUsageRepository implements AiUsageRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(record: AiUsageRecord): Promise<void> {
    await this.db.aiUsage.create({ data: record });
  }
}
