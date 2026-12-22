-- Cliente/arquivo suspeito (1.98.0): marca no cliente que veio de lead suspeito,
-- portal suspenso pela equipe e quarentena de arquivo. Só aditivo.
-- Cliente suspeito (veio de lead suspeito) e acesso ao portal suspenso.
ALTER TABLE "customers" ADD COLUMN "suspectAt" TIMESTAMP(3);
ALTER TABLE "customers" ADD COLUMN "suspectReason" TEXT;
ALTER TABLE "customers" ADD COLUMN "suspectLeadId" TEXT;
ALTER TABLE "customers" ADD COLUMN "trustedAt" TIMESTAMP(3);
ALTER TABLE "customers" ADD COLUMN "trustedByUserId" TEXT;
ALTER TABLE "customers" ADD COLUMN "portalBlockedAt" TIMESTAMP(3);
ALTER TABLE "customers" ADD COLUMN "portalBlockedReason" TEXT;
ALTER TABLE "customers" ADD COLUMN "portalBlockedByUserId" TEXT;

-- Quarentena de arquivo enviado por lead suspeito.
ALTER TABLE "documents" ADD COLUMN "quarantinedAt" TIMESTAMP(3);
ALTER TABLE "documents" ADD COLUMN "quarantineReason" TEXT;
ALTER TABLE "documents" ADD COLUMN "quarantineLeadId" TEXT;
ALTER TABLE "documents" ADD COLUMN "quarantineReleasedAt" TIMESTAMP(3);
ALTER TABLE "documents" ADD COLUMN "quarantineReleasedByUserId" TEXT;
