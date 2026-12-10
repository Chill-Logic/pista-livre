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
  /**
   * This delivery owns the processing: either the event is new, or a previous
   * attempt FAILED (or got stuck RECEIVED without finishing) and this delivery
   * atomically re-claimed it. false = already handled, or another delivery is
   * processing it right now.
   */
  isNew: boolean;
}

export interface WebhookRepository {
  /**
   * Idempotent insert + atomic claim. A new (provider, eventId) is inserted and
   * claimed. An existing one is re-claimed only when it FAILED, or stayed
   * RECEIVED without `processedAt` for longer than the claim lease (the process
   * died mid-way) — via a conditional update, so two concurrent retries never
   * both process it. Anything else returns isNew=false.
   */
  record(data: RecordWebhookData): Promise<WebhookRecord>;
  markProcessed(id: string): Promise<void>;
  /** Recognised but not acted upon — acknowledged so the provider queue flows. */
  markIgnored(id: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
}

/**
 * How long a RECEIVED (claimed, unfinished) event is considered in flight. A
 * retry inside this window is a duplicate; after it, the attempt is presumed
 * dead and the retry takes over.
 */
export const WEBHOOK_CLAIM_LEASE_MS = 5 * 60_000;

/**
 * Whether an existing event row may be re-claimed by a new delivery. Pure, so
 * the rule is tested; the repository applies the same rule atomically in SQL.
 */
export function isReclaimable(
  row: { status: string; processedAt: Date | null; claimedAt: Date | null },
  now: Date,
): boolean {
  if (row.status === "FAILED") return true;
  if (row.status !== "RECEIVED" || row.processedAt) return false;
  return !row.claimedAt || now.getTime() - row.claimedAt.getTime() >= WEBHOOK_CLAIM_LEASE_MS;
}
