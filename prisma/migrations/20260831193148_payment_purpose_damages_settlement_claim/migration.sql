-- Add new charge purposes. Own migration + values not used here (Postgres
-- forbids using a freshly-added enum value in the same transaction).
ALTER TYPE "PaymentPurpose" ADD VALUE IF NOT EXISTS 'DAMAGES';
ALTER TYPE "PaymentPurpose" ADD VALUE IF NOT EXISTS 'SETTLEMENT';
ALTER TYPE "PaymentPurpose" ADD VALUE IF NOT EXISTS 'CLAIM';
