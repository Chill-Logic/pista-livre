-- Avisos do sistema também no grupo do WhatsApp: o grupo, os tipos escolhidos e
-- a antecedência do "vence em breve" (mensal e semanal); e o registro do que já
-- foi mandado, para o mesmo evento não ir duas vezes.
ALTER TABLE "notification_config" ADD COLUMN "whatsappGroupId" TEXT;
ALTER TABLE "notification_config" ADD COLUMN "whatsappTypes" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "notification_config" ADD COLUMN "dueSoonMonthlyDays" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "notification_config" ADD COLUMN "dueSoonWeeklyDays" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "group_notices" (
    "dedupKey" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "group_notices_pkey" PRIMARY KEY ("dedupKey")
);
