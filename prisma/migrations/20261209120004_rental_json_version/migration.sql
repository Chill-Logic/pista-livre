-- Optimistic concurrency for the rental's Json lists (billingWaivedDays,
-- rentCredits, additionalDrivers, rateSegments): every write of them is
-- conditional on the version read and increments it (no more lost updates
-- between the screen, the assistant and the daily job). Existing rows start at
-- 0; nothing else changes.
ALTER TABLE "rentals" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 0;
