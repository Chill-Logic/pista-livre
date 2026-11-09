import type {
  AiUsageEntry,
  AiUsageRange,
  AiUsageRecord,
  AiUsageSlice,
  AiUsageTotals,
} from "./ai-usage.entity";

export interface AiUsageRepository {
  create(record: AiUsageRecord): Promise<void>;
  totals(range: AiUsageRange): Promise<AiUsageTotals>;
  /** Calls and cost per value of the field, most expensive first. */
  slices(range: AiUsageRange, by: "sessionType" | "model" | "userId"): Promise<AiUsageSlice[]>;
  /** Newest first. */
  list(
    range: AiUsageRange,
    page: number,
    pageSize: number,
  ): Promise<{ items: AiUsageEntry[]; total: number }>;
}
