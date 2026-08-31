-- Trilha de atividades do SDR por lead + flag de sandbox (isTest).
CREATE TYPE "LeadActivityType" AS ENUM ('NOTE','FIRST_CONTACT','CALL','CONTACT_ATTEMPT','WHATSAPP','MEETING','STATUS_CHANGE');

ALTER TABLE "leads" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "lead_activities" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" "LeadActivityType" NOT NULL,
    "note" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_activities_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "lead_activities_leadId_idx" ON "lead_activities"("leadId");
ALTER TABLE "lead_activities" ADD CONSTRAINT "lead_activities_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Campanha de teste: leads que entram por ela herdam isTest.
ALTER TABLE "campaign_links" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;
