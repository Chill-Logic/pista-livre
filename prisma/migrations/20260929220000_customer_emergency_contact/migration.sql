-- Contato de emergência / secundário do cliente. Além do uso óbvio (acidente
-- com a moto), é o segundo caminho para falar com quem sumiu — e o destino
-- extra de notificação no Asaas (additionalEmails) e de assinatura no Clicksign.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "emergencyContactName" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "emergencyContactRelation" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "emergencyContactPhone" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "emergencyContactEmail" TEXT;
