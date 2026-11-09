import type { PrismaClient } from "@prisma/client";
import type {
  AiSessionType,
  AiUsageEntry,
  AiUsageOrigin,
  AiUsageRange,
  AiUsageRecord,
  AiUsageSlice,
  AiUsageTotals,
} from "@/core/ai-usage/ai-usage.entity";
import type { AiUsageRepository } from "@/core/ai-usage/ai-usage.repository";

const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000;

export class PrismaAiUsageRepository implements AiUsageRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(record: AiUsageRecord): Promise<void> {
    await this.db.aiUsage.create({ data: record });
  }

  async totals({ start, end }: AiUsageRange): Promise<AiUsageTotals> {
    const agg = await this.db.aiUsage.aggregate({
      where: { createdAt: { gte: start, lt: end } },
      _count: { _all: true },
      _sum: {
        costUsd: true,
        inputTokens: true,
        outputTokens: true,
        cacheReadTokens: true,
        cacheCreationTokens: true,
      },
    });
    return {
      calls: agg._count._all,
      costUsd: round6(agg._sum.costUsd?.toNumber() ?? 0),
      inputTokens: agg._sum.inputTokens ?? 0,
      outputTokens: agg._sum.outputTokens ?? 0,
      cacheReadTokens: agg._sum.cacheReadTokens ?? 0,
      cacheCreationTokens: agg._sum.cacheCreationTokens ?? 0,
    };
  }

  async slices(
    { start, end }: AiUsageRange,
    by: "sessionType" | "model" | "userId",
  ): Promise<AiUsageSlice[]> {
    const rows = await this.db.aiUsage.groupBy({
      by: by === "model" ? ["model", "provider"] : [by],
      where: { createdAt: { gte: start, lt: end } },
      _count: { _all: true },
      _sum: { costUsd: true },
    });
    const names = by === "userId" ? await this.userNames(rows.map((r) => r.userId as string)) : null;
    return rows
      .map((r) => ({
        key: String(r[by] ?? "—"),
        label:
          by === "model"
            ? ((r.provider as string | undefined) ?? null)
            : names
              ? (names.get(r.userId as string) ?? null)
              : null,
        calls: r._count._all,
        costUsd: round6(r._sum.costUsd?.toNumber() ?? 0),
      }))
      .sort((a, b) => b.costUsd - a.costUsd);
  }

  async list(
    { start, end }: AiUsageRange,
    page: number,
    pageSize: number,
  ): Promise<{ items: AiUsageEntry[]; total: number }> {
    const where = { createdAt: { gte: start, lt: end } };
    const [rows, total] = await Promise.all([
      this.db.aiUsage.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.aiUsage.count({ where }),
    ]);
    const names = await this.userNames(rows.map((r) => r.userId));
    return {
      total,
      items: rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        originType: r.originType as AiUsageOrigin["type"],
        originId: r.originId,
        userId: r.userId,
        userName: names.get(r.userId) ?? null,
        sessionType: r.sessionType as AiSessionType,
        provider: r.provider,
        model: r.model,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        cacheReadTokens: r.cacheReadTokens,
        cacheCreationTokens: r.cacheCreationTokens,
        costUsd: r.costUsd.toNumber(),
        requestId: r.requestId,
      })),
    };
  }

  // `userId` has no FK (the cost outlives the user): names in one query.
  private async userNames(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const users = await this.db.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, name: true },
    });
    return new Map(users.map((u) => [u.id, u.name]));
  }
}
