-- Rascunho do contrato guardado no servidor (editor + chat + MCP no mesmo texto).
CREATE TABLE "contract_drafts" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "rentalId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedVia" TEXT NOT NULL DEFAULT 'template',
    "updatedByUserId" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_drafts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "contract_drafts_rentalId_templateId_key" ON "contract_drafts"("rentalId", "templateId");
CREATE INDEX "contract_drafts_companyId_idx" ON "contract_drafts"("companyId");

ALTER TABLE "contract_drafts" ADD CONSTRAINT "contract_drafts_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "rentals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
