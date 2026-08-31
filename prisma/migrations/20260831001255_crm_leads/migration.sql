-- CRM: links de campanha rastreáveis + leads com atribuição first/last touch.
CREATE TYPE "LeadStatus" AS ENUM ('NEW','CONTACTED','QUALIFYING','DOCUMENTS','CONTRACT','WON','LOST');

CREATE TABLE "campaign_links" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "utmSource" TEXT NOT NULL,
    "utmMedium" TEXT NOT NULL,
    "utmCampaign" TEXT NOT NULL,
    "utmTerm" TEXT,
    "utmContent" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "campaign_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "campaign_links_code_key" ON "campaign_links"("code");
CREATE INDEX "campaign_links_companyId_idx" ON "campaign_links"("companyId");
ALTER TABLE "campaign_links" ADD CONSTRAINT "campaign_links_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "desiredModelId" TEXT,
    "desiredVehicle" TEXT,
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "notes" TEXT,
    "campaignLinkId" TEXT,
    "customerId" TEXT,
    "firstUtmSource" TEXT, "firstUtmMedium" TEXT, "firstUtmCampaign" TEXT,
    "firstUtmTerm" TEXT, "firstUtmContent" TEXT, "firstReferrer" TEXT,
    "firstLanding" TEXT, "firstTouchAt" TIMESTAMP(3),
    "lastUtmSource" TEXT, "lastUtmMedium" TEXT, "lastUtmCampaign" TEXT,
    "lastUtmTerm" TEXT, "lastUtmContent" TEXT, "lastReferrer" TEXT,
    "lastLanding" TEXT, "lastTouchAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "leads_companyId_idx" ON "leads"("companyId");
CREATE INDEX "leads_status_idx" ON "leads"("status");
CREATE INDEX "leads_campaignLinkId_idx" ON "leads"("campaignLinkId");
ALTER TABLE "leads" ADD CONSTRAINT "leads_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "leads" ADD CONSTRAINT "leads_campaignLinkId_fkey" FOREIGN KEY ("campaignLinkId") REFERENCES "campaign_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "leads" ADD CONSTRAINT "leads_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "leads" ADD CONSTRAINT "leads_desiredModelId_fkey" FOREIGN KEY ("desiredModelId") REFERENCES "models"("id") ON DELETE SET NULL ON UPDATE CASCADE;
