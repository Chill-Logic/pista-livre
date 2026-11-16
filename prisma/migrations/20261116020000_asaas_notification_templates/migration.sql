-- Modelos de notificação do Asaas por periodicidade da locação.
CREATE TABLE "asaas_notification_templates" (
  "period" TEXT NOT NULL,
  "slots" JSONB NOT NULL,
  "updatedByUserId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "asaas_notification_templates_pkey" PRIMARY KEY ("period")
);
