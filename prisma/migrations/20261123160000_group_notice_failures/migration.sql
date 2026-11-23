-- Aviso do grupo que falhou não some: fica FAILED com o texto para tentar de novo.
ALTER TABLE "group_notices" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'SENT';
ALTER TABLE "group_notices" ADD COLUMN "chatId" TEXT;
ALTER TABLE "group_notices" ADD COLUMN "type" TEXT;
ALTER TABLE "group_notices" ADD COLUMN "title" TEXT;
ALTER TABLE "group_notices" ADD COLUMN "text" TEXT;
ALTER TABLE "group_notices" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "group_notices" ADD COLUMN "lastError" TEXT;
ALTER TABLE "group_notices" ADD COLUMN "failedAt" TIMESTAMP(3);

CREATE INDEX "group_notices_status_failedAt_idx" ON "group_notices"("status", "failedAt");
