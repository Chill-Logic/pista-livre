import { computeCostUsd } from "./ai-pricing";
import { hasTokens, type AiCallTrace, type AiSessionType, type AiTokenUsage } from "./ai-usage.entity";
import type { AiUsageRepository } from "./ai-usage.repository";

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
