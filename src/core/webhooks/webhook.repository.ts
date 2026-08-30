export interface RecordWebhookData {
  provider: string;
  eventId: string;
  eventType: string;
  payload: unknown;
}

export interface WebhookRecord {
  id: string;
  provider: string;
  eventId: string;
  isNew: boolean;
}

export interface WebhookRepository {
  /**
   * Idempotent insert. If (provider, eventId) already exists, returns the
   * existing record with isNew=false so the caller can skip reprocessing.
   */
  record(data: RecordWebhookData): Promise<WebhookRecord>;
  markProcessed(id: string): Promise<void>;
  /** Recognised but not acted upon — acknowledged so the provider queue flows. */
  markIgnored(id: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
}
