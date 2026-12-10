import type { WebhookRepository } from "./webhook.repository";

export interface IngestInput {
  provider: string;
  eventId: string;
  eventType: string;
  payload: unknown;
}

export type IngestOutcome = "processed" | "ignored" | "duplicate" | "failed";

/**
 * What the provider-specific `process` callback did. Returning `"ignored"` (or
 * nothing / `"processed"`) still ACKs the webhook; only a thrown error fails it.
 */
export type ProcessResult = "processed" | "ignored" | void;

/**
 * Reusable webhook ingestion: guarantees idempotency and records the audit
 * trail. The provider-specific business logic is supplied as `process`, so this
 * service stays identical for Asaas, Clicksign or any future provider (DRY).
 */
export class WebhookService {
  constructor(private readonly repo: WebhookRepository) {}

  async ingest(
    input: IngestInput,
    process: () => Promise<ProcessResult>,
  ): Promise<IngestOutcome> {
    const record = await this.repo.record(input);

    // Already handled (or being handled right now by another delivery). A
    // FAILED or stuck event is re-claimed by the repository and comes back as
    // isNew, so a provider retry does reprocess it.
    if (!record.isNew) return "duplicate";

    try {
      const result = await process();
      if (result === "ignored") {
        await this.repo.markIgnored(record.id);
        return "ignored";
      }
      await this.repo.markProcessed(record.id);
      return "processed";
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.repo.markFailed(record.id, message);
      return "failed";
    }
  }
}
