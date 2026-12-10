-- Despesa do parceiro paga pela empresa (sai do repasse do período do pagamento).
CREATE TABLE "partner_contract_expenses" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "rentalId" TEXT,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paidAt" DATE NOT NULL,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "partner_contract_expenses_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "partner_contract_expenses_contractId_idx" ON "partner_contract_expenses"("contractId");
CREATE INDEX "partner_contract_expenses_vehicleId_idx" ON "partner_contract_expenses"("vehicleId");
ALTER TABLE "partner_contract_expenses" ADD CONSTRAINT "partner_contract_expenses_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "partner_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
