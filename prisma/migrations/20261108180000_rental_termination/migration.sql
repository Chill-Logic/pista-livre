-- Rescisão da locação: quando, por quê (motivos múltiplos + texto do "Outro"),
-- observação, quem e quando registrou. Tudo nullable — só a rescindida tem.
ALTER TABLE "rentals" ADD COLUMN "terminatedAt" TIMESTAMP(3);
ALTER TABLE "rentals" ADD COLUMN "terminationReasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "rentals" ADD COLUMN "terminationOtherReason" TEXT;
ALTER TABLE "rentals" ADD COLUMN "terminationNotes" TEXT;
ALTER TABLE "rentals" ADD COLUMN "terminatedByUserId" TEXT;
ALTER TABLE "rentals" ADD COLUMN "terminationRecordedAt" TIMESTAMP(3);
