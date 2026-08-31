-- Motivo de perda do lead (limpo ao retomar).
ALTER TABLE "leads" ADD COLUMN "lostReason" TEXT;

-- Retomada: cópia linkada à origem + motivo da retomada (cadeia de tentativas).
ALTER TABLE "leads" ADD COLUMN "reopenReason" TEXT;
ALTER TABLE "leads" ADD COLUMN "reopenedFromId" TEXT;
CREATE INDEX "leads_reopenedFromId_idx" ON "leads"("reopenedFromId");
ALTER TABLE "leads" ADD CONSTRAINT "leads_reopenedFromId_fkey" FOREIGN KEY ("reopenedFromId") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;
