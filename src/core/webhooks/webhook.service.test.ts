import { test } from "node:test";
import assert from "node:assert/strict";
import { WebhookService } from "./webhook.service";
import {
  WEBHOOK_CLAIM_LEASE_MS,
  isReclaimable,
  type RecordWebhookData,
  type WebhookRecord,
  type WebhookRepository,
} from "./webhook.repository";

/** In-memory repo applying the same reclaim rule as the Prisma one. */
class FakeRepo implements WebhookRepository {
  rows = new Map<string, { id: string; status: string; processedAt: Date | null; claimedAt: Date | null }>();
  now = new Date("2026-12-09T12:00:00Z");
  async record(data: RecordWebhookData): Promise<WebhookRecord> {
    const key = `${data.provider}:${data.eventId}`;
    const row = this.rows.get(key);
    if (!row) {
      this.rows.set(key, { id: key, status: "RECEIVED", processedAt: null, claimedAt: this.now });
      return { id: key, provider: data.provider, eventId: data.eventId, isNew: true };
    }
    const claim = isReclaimable(row, this.now);
    if (claim) Object.assign(row, { status: "RECEIVED", processedAt: null, claimedAt: this.now });
    return { id: key, provider: data.provider, eventId: data.eventId, isNew: claim };
  }
  async markProcessed(id: string) {
    this.byId(id).status = "PROCESSED";
    this.byId(id).processedAt = this.now;
  }
  async markIgnored(id: string) {
    this.byId(id).status = "IGNORED";
    this.byId(id).processedAt = this.now;
  }
  async markFailed(id: string) {
    this.byId(id).status = "FAILED";
    this.byId(id).processedAt = this.now;
  }
  private byId(id: string) {
    return [...this.rows.values()].find((r) => r.id === id)!;
  }
}

const input = { provider: "asaas", eventId: "evt_1", eventType: "PAYMENT_RECEIVED", payload: {} };

test("a failed event is reprocessed on the provider's retry", async () => {
  const repo = new FakeRepo();
  const svc = new WebhookService(repo);
  let calls = 0;
  assert.equal(
    await svc.ingest(input, async () => {
      calls++;
      throw new Error("db down");
    }),
    "failed",
  );
  assert.equal(await svc.ingest(input, async () => void calls++), "processed");
  assert.equal(calls, 2);
  // Processed now: a third delivery is a duplicate.
  assert.equal(await svc.ingest(input, async () => void calls++), "duplicate");
  assert.equal(calls, 2);
});

test("an event in flight is a duplicate until its lease expires", async () => {
  const repo = new FakeRepo();
  const svc = new WebhookService(repo);
  await repo.record(input); // claimed, never finished
  assert.equal(await svc.ingest(input, async () => "processed"), "duplicate");
  repo.now = new Date(repo.now.getTime() + WEBHOOK_CLAIM_LEASE_MS);
  assert.equal(await svc.ingest(input, async () => "processed"), "processed");
});

test("isReclaimable: only FAILED or stale RECEIVED", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  const old = new Date(now.getTime() - WEBHOOK_CLAIM_LEASE_MS - 1);
  assert.equal(isReclaimable({ status: "FAILED", processedAt: now, claimedAt: now }, now), true);
  assert.equal(isReclaimable({ status: "PROCESSED", processedAt: now, claimedAt: old }, now), false);
  assert.equal(isReclaimable({ status: "IGNORED", processedAt: now, claimedAt: old }, now), false);
  assert.equal(isReclaimable({ status: "RECEIVED", processedAt: null, claimedAt: now }, now), false);
  assert.equal(isReclaimable({ status: "RECEIVED", processedAt: null, claimedAt: old }, now), true);
  // Rows from before the lease column: no claimedAt = stale.
  assert.equal(isReclaimable({ status: "RECEIVED", processedAt: null, claimedAt: null }, now), true);
});
