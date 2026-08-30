-- Default rent billing timing is postpaid (pay after using the cycle).
ALTER TABLE "rentals" ALTER COLUMN "rentBillingTiming" SET DEFAULT 'CYCLE_END';

-- Existing rows were backfilled with the previous default; align them.
UPDATE "rentals" SET "rentBillingTiming" = 'CYCLE_END'
WHERE "rentBillingTiming" = 'CYCLE_START';
