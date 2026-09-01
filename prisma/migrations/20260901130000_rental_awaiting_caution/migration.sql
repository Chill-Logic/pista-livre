-- Adds "Aguardando caução" to the RentalStatus enum, between CONTRACT_PENDING
-- (aguardando assinatura) and ACTIVE (ativa). Standalone migration: a new enum
-- value must not be used in the same transaction that adds it (Postgres).
ALTER TYPE "RentalStatus" ADD VALUE IF NOT EXISTS 'AWAITING_CAUTION' BEFORE 'ACTIVE';
