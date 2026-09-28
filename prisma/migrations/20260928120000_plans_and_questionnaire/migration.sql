-- Planos comerciais + questionário público (fluxo não logado de prospecção).
-- Aditivo: nenhuma coluna existente muda de tipo ou vira NOT NULL.

-- CreateEnum
CREATE TYPE "QuestionnaireStep" AS ENUM ('QUALIFICATION', 'PLANS', 'REGISTRATION', 'DONE');

-- AlterTable: qualificação respondida pelo próprio lead no questionário.
ALTER TABLE "leads" ADD COLUMN     "workApps" TEXT[],
ADD COLUMN     "appsExperience" TEXT,
ADD COLUMN     "incomeType" TEXT,
ADD COLUMN     "wantsOwnVehicle" BOOLEAN,
ADD COLUMN     "interestedPlanId" TEXT,
ADD COLUMN     "qualifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "plans" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "rate" DECIMAL(10,2) NOT NULL,
    "ratePeriod" "RatePeriod" NOT NULL DEFAULT 'MONTHLY',
    "durationMonths" INTEGER,
    "renewable" BOOLEAN NOT NULL DEFAULT false,
    "noFidelity" BOOLEAN NOT NULL DEFAULT false,
    "ownershipAtEnd" BOOLEAN NOT NULL DEFAULT false,
    "highlights" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questionnaire_sessions" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "leadId" TEXT,
    "campaignLinkId" TEXT,
    "step" "QuestionnaireStep" NOT NULL DEFAULT 'QUALIFICATION',
    "planId" TEXT,
    "draft" TEXT,
    "customerId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "questionnaire_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plans_slug_key" ON "plans"("slug");
CREATE INDEX "plans_companyId_idx" ON "plans"("companyId");
CREATE UNIQUE INDEX "questionnaire_sessions_token_key" ON "questionnaire_sessions"("token");
CREATE INDEX "questionnaire_sessions_leadId_idx" ON "questionnaire_sessions"("leadId");
CREATE INDEX "questionnaire_sessions_companyId_idx" ON "questionnaire_sessions"("companyId");

-- FKs de escopo de empresa (mesmo padrão aditivo da Fatia 3 do multi-tenant).
ALTER TABLE "plans" ADD CONSTRAINT "plans_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "questionnaire_sessions" ADD CONSTRAINT "questionnaire_sessions_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "questionnaire_sessions" ADD CONSTRAINT "questionnaire_sessions_leadId_fkey"
  FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "questionnaire_sessions" ADD CONSTRAINT "questionnaire_sessions_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
