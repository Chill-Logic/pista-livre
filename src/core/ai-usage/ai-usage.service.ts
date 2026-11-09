import { computeCostUsd } from "./ai-pricing";
import {
  hasTokens,
  type AiCallTrace,
  type AiSessionType,
  type AiTokenUsage,
  type AiUsageEntry,
  type AiUsageRange,
  type AiUsageSlice,
  type AiUsageTotals,
} from "./ai-usage.entity";
import { addMonths, type MonthKey } from "../shared/month";
import type { AiUsageRepository } from "./ai-usage.repository";

export interface AiUsageSummary {
  month: MonthKey;
  totals: AiUsageTotals;
  bySession: AiUsageSlice[];
  byModel: AiUsageSlice[];
  byUser: AiUsageSlice[];
  /** The last 6 months up to `month`, oldest first (the trend). */
  months: { month: MonthKey; calls: number; costUsd: number }[];
}

/**
 * A month in Brasília as instants: `createdAt` is a timestamp, and the
 * operation's month starts at 00:00 BRT (UTC-3, no DST since 2019).
 */
export function monthRangeInBrasilia(month: MonthKey): AiUsageRange {
  return {
    start: new Date(`${month}-01T00:00:00-03:00`),
    end: new Date(`${addMonths(month, 1)}-01T00:00:00-03:00`),
  };
}

export interface RecordAiUsageParams {
  trace: AiCallTrace;
  sessionType: AiSessionType;
  provider: string;
  usage: AiTokenUsage | null | undefined;
}

/**
 * Persists the tokens/cost of one AI call.
 *
 * Best-effort: NEVER throws to the caller — a failure capturing the cost must
 * not break the personalization. Silently skips a call with no tokens (it
 * never reached the provider, or the answer had no usage).
 */
export class AiUsageService {
  constructor(private readonly repo: AiUsageRepository) {}

  /** The month at a glance (admin screen). Money comes ready: the SPA never adds up. */
  async summary(month: MonthKey): Promise<AiUsageSummary> {
    const range = monthRangeInBrasilia(month);
    const trend = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5));
    const [totals, bySession, byModel, byUser, months] = await Promise.all([
      this.repo.totals(range),
      this.repo.slices(range, "sessionType"),
      this.repo.slices(range, "model"),
      this.repo.slices(range, "userId"),
      Promise.all(
        trend.map(async (key) => {
          const t = await this.repo.totals(monthRangeInBrasilia(key));
          return { month: key, calls: t.calls, costUsd: t.costUsd };
        }),
      ),
    ]);
    return { month, totals, bySession, byModel, byUser, months };
  }

  /** The month's calls, newest first. */
  list(month: MonthKey, page: number, pageSize: number): Promise<{ items: AiUsageEntry[]; total: number }> {
    return this.repo.list(monthRangeInBrasilia(month), page, pageSize);
  }

  async record({ trace, sessionType, provider, usage }: RecordAiUsageParams): Promise<void> {
    try {
      if (!usage || !hasTokens(usage)) return;
      await this.repo.create({
        ...usage,
        originType: trace.origin.type,
        originId: trace.origin.id,
        userId: trace.userId,
        sessionType,
        provider,
        costUsd: computeCostUsd(usage),
      });
    } catch (error) {
      console.warn(
        `[ai-usage] Falha ao registrar uso de IA (origem ${trace.origin.type}#${trace.origin.id}, ${sessionType}): ${String(error)}`,
      );
    }
  }
}
