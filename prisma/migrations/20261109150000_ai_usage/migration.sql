-- Uso e custo de cada chamada de IA (tokens + USD). Aditiva.

-- CreateTable
CREATE TABLE "ai_usages" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "originType" TEXT NOT NULL,
    "originId" TEXT,
    "userId" TEXT NOT NULL,
    "sessionType" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheReadTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheCreationTokens" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usages_originType_originId_idx" ON "ai_usages"("originType", "originId");
CREATE INDEX "ai_usages_userId_idx" ON "ai_usages"("userId");
CREATE INDEX "ai_usages_sessionType_idx" ON "ai_usages"("sessionType");
CREATE INDEX "ai_usages_model_idx" ON "ai_usages"("model");
CREATE INDEX "ai_usages_createdAt_idx" ON "ai_usages"("createdAt");
CREATE INDEX "ai_usages_companyId_idx" ON "ai_usages"("companyId");

-- AddForeignKey
ALTER TABLE "ai_usages" ADD CONSTRAINT "ai_usages_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
