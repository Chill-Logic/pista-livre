-- Webhook retry: a FAILED (or stuck RECEIVED) event is re-claimed by the
-- provider's next delivery instead of being dropped as a duplicate.
-- `claimedAt` is the processing lease; old rows keep it NULL (= stale, so a
-- stuck one is retried on the next delivery). No data is changed.
ALTER TABLE "webhook_events" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "claimedAt" TIMESTAMP(3);
