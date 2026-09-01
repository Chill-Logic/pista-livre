-- Adds "Desistência" (WITHDRAWN) to the RentalStatus enum: the customer gave up
-- before activating (distinct from CANCELLED, which is a staff cancellation).
-- Standalone migration: a new enum value must not be used in the same
-- transaction that adds it (Postgres).
ALTER TYPE "RentalStatus" ADD VALUE IF NOT EXISTS 'WITHDRAWN';
