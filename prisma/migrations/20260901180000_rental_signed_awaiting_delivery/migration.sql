-- Adds two RentalStatus steps to the pre-activation flow:
--   Aguardando assinatura → SIGNED (Assinado) → Aguardando caução →
--   AWAITING_DELIVERY (Aguardando entrega) → Ativa.
-- New enum values must not be used in the same transaction that adds them.
ALTER TYPE "RentalStatus" ADD VALUE IF NOT EXISTS 'SIGNED' BEFORE 'AWAITING_CAUTION';
ALTER TYPE "RentalStatus" ADD VALUE IF NOT EXISTS 'AWAITING_DELIVERY' BEFORE 'ACTIVE';
