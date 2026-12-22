-- Formulário público mais seguro (1.98.0): sessão guarda o que a pessoa digitou
-- e a equipe pode bloquear IP / navegador. Só aditivo.
ALTER TABLE "questionnaire_sessions" ADD COLUMN "prefill" TEXT;

CREATE TABLE "public_blocks" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "reason" TEXT,
    "sourceLeadId" TEXT,
    "createdByUserId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "public_blocks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "public_blocks_kind_value_idx" ON "public_blocks"("kind", "value");
CREATE INDEX "public_blocks_sourceLeadId_idx" ON "public_blocks"("sourceLeadId");
CREATE INDEX "public_blocks_companyId_idx" ON "public_blocks"("companyId");
ALTER TABLE "public_blocks" ADD CONSTRAINT "public_blocks_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
