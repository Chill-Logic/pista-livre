-- Fine/interest sent to the provider + settlement data (paid value/date) and a
-- direct customer link, to power delinquency metrics without hitting the
-- provider's query/pagination limits.
ALTER TABLE "payments" ADD COLUMN "customerId" TEXT;
ALTER TABLE "payments" ADD COLUMN "finePercent" DECIMAL(5,2);
ALTER TABLE "payments" ADD COLUMN "interestPercent" DECIMAL(5,2);
ALTER TABLE "payments" ADD COLUMN "paidValue" DECIMAL(10,2);
ALTER TABLE "payments" ADD COLUMN "paidAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "payments_customerId_idx" ON "payments"("customerId");
