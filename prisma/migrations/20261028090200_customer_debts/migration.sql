-- Débitos do CLIENTE com a gente. O saldo nunca é coluna: valor − o que a parte
-- da diária abateu (derivado dos pix) − pagamentos diretos.
CREATE TYPE "CustomerDebtOrigin" AS ENUM ('CLAIM', 'DAMAGES', 'TRAFFIC_FINE', 'SETTLEMENT', 'OTHER');

CREATE TABLE "customer_debts" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "origin" "CustomerDebtOrigin" NOT NULL,
    "description" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "incurredAt" TIMESTAMP(3) NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_debts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "customer_debt_payments" (
    "id" TEXT NOT NULL,
    "debtId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_debt_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "customer_debts_customerId_idx" ON "customer_debts"("customerId");
CREATE INDEX "customer_debts_companyId_idx" ON "customer_debts"("companyId");
CREATE INDEX "customer_debt_payments_debtId_idx" ON "customer_debt_payments"("debtId");

ALTER TABLE "customer_debts" ADD CONSTRAINT "customer_debts_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_debt_payments" ADD CONSTRAINT "customer_debt_payments_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "customer_debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Escopo de empresa (Fatia 3): FK no SQL cru, como nas demais tabelas.
ALTER TABLE "customer_debts" ADD CONSTRAINT "customer_debts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
