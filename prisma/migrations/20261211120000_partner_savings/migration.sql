-- Caixinha do parceiro: dinheiro separado pela gestão (só registro).
CREATE TABLE "partner_savings_entries" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "savedAt" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "partner_savings_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "partner_savings_entries_contractId_idx" ON "partner_savings_entries"("contractId");
ALTER TABLE "partner_savings_entries" ADD CONSTRAINT "partner_savings_entries_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "partner_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
