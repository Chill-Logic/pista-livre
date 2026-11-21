-- Desconto a dar numa cobrança de aluguel futura (ex.: devolver a multa cobrada
-- acima da regra de 2%). Um por cobrança de origem.
CREATE TABLE "charge_discounts" (
    "id" TEXT NOT NULL,
    "rentalId" TEXT NOT NULL,
    "customerId" TEXT,
    "sourcePaymentId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "appliedPaymentId" TEXT,
    "rentCreditId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),
    CONSTRAINT "charge_discounts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "charge_discounts_sourcePaymentId_key" ON "charge_discounts"("sourcePaymentId");
CREATE INDEX "charge_discounts_rentalId_status_idx" ON "charge_discounts"("rentalId", "status");
