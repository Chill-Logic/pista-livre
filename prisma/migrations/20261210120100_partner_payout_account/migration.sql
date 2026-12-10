-- Repasse pago ao parceiro + mês fechado (congelado).
CREATE TABLE "partner_payout_payments" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "paidAt" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "referenceYear" INTEGER NOT NULL,
    "referenceMonth" INTEGER NOT NULL,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "partner_payout_payments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "partner_payout_payments_contractId_idx" ON "partner_payout_payments"("contractId");
ALTER TABLE "partner_payout_payments" ADD CONSTRAINT "partner_payout_payments_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "partner_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "partner_payout_closings" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "base" DECIMAL(12,2) NOT NULL,
    "adjustments" JSONB NOT NULL DEFAULT '[]',
    "carryIn" DECIMAL(12,2) NOT NULL,
    "payout" DECIMAL(12,2) NOT NULL,
    "carryOut" DECIMAL(12,2) NOT NULL,
    "paymentId" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "partner_payout_closings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "partner_payout_closings_contractId_year_month_key" ON "partner_payout_closings"("contractId", "year", "month");
CREATE INDEX "partner_payout_closings_paymentId_idx" ON "partner_payout_closings"("paymentId");
ALTER TABLE "partner_payout_closings" ADD CONSTRAINT "partner_payout_closings_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "partner_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
