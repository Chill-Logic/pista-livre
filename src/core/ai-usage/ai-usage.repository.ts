import type { AiUsageRecord } from "./ai-usage.entity";

export interface AiUsageRepository {
  create(record: AiUsageRecord): Promise<void>;
}
