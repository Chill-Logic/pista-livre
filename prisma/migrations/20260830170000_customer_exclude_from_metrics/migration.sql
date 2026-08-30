-- Exclude a customer's charges from delinquency metrics (e.g. test data that
-- polluted the base).
ALTER TABLE "customers" ADD COLUMN "excludeFromMetrics" BOOLEAN NOT NULL DEFAULT false;
