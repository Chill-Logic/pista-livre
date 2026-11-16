-- Link de pagamento para QUALQUER cobrança do Asaas + "aceita cartão" por cobrança.
ALTER TABLE "payments" ADD COLUMN "acceptsCard" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "payment_links" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'BALANCE';
ALTER TABLE "payment_links" ALTER COLUMN "rentalId" DROP NOT NULL;
ALTER TABLE "payment_links" ALTER COLUMN "expiresAt" DROP NOT NULL;
