-- Allow charges not tied to a rental (avulsas: only a customer) — emitted in the
-- Financeiro screen or reconciled from the Asaas panel.
ALTER TABLE "payments" ALTER COLUMN "rentalId" DROP NOT NULL;
