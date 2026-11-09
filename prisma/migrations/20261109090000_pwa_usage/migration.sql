-- PWA: uso pelo app instalado (header X-Client-Mode: pwa), clique em "Instalar"
-- no convite e convite dispensado. Tudo nullable (aditivo).
ALTER TABLE "users" ADD COLUMN "pwaFirstUsedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "pwaLastUsedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "pwaInstalledAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "pwaInviteDismissedAt" TIMESTAMP(3);
ALTER TABLE "customers" ADD COLUMN "pwaFirstUsedAt" TIMESTAMP(3);
ALTER TABLE "customers" ADD COLUMN "pwaLastUsedAt" TIMESTAMP(3);
ALTER TABLE "customers" ADD COLUMN "pwaInstalledAt" TIMESTAMP(3);
ALTER TABLE "customers" ADD COLUMN "pwaInviteDismissedAt" TIMESTAMP(3);
