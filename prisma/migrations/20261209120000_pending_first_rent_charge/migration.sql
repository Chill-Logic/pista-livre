-- 1ª cobrança da automação adiada para perto do vencimento (aditiva).
ALTER TABLE "rentals" ADD COLUMN "pendingFirstChargeDate" TIMESTAMP(3);
ALTER TABLE "rentals" ADD COLUMN "pendingFirstChargeAmount" TEXT;
