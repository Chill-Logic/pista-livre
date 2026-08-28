import type { WebhookRepository } from "./webhook.repository";

export interface IngestInput {
  provider: string;
  eventId: string;
  eventType: string;
  payload: unknown;
}

export type IngestOutcome = "processed" | "duplicate" | "failed";

/**
 * Reusable webhook ingestion: guarantees idempotency and records the audit
 * trail. The provider-specific business logic is supplied as `process`, so this
 * service stays identical for Asaas, Clicksign or any future provider (DRY).
 */
export class WebhookService {
  constructor(private readonly repo: WebhookRepository) {}

  async ingest(
    input: IngestInput,
    process: () => Promise<void>,
  ): Promise<IngestOutcome> {
    const record = await this.repo.record(input);

    // Already delivered once — providers retry aggressively, so we no-op.
    if (!record.isNew) return "duplicate";

    try {
      await process();
      await this.repo.markProcessed(record.id);
      return "processed";
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.repo.markFailed(record.id, message);
      return "failed";
    }
  }
}
