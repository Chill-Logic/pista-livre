-- Card being charged right now on a payment link: a database lock (with a lease)
-- against the double click on "Pagar", replacing the in-memory Set.
ALTER TABLE "payment_links" ADD COLUMN IF NOT EXISTS "cardProcessingAt" TIMESTAMP(3);
