-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('CAUTION', 'RENT', 'FINE', 'OTHER');

-- AlterTable: link a customer to its Asaas payment identity
ALTER TABLE "customers" ADD COLUMN     "asaasCustomerId" TEXT;

-- AlterTable: attribute a charge (purpose) + carry our reference + human label
ALTER TABLE "payments" ADD COLUMN     "externalReference" TEXT,
ADD COLUMN     "label" TEXT,
ADD COLUMN     "purpose" "PaymentPurpose" NOT NULL DEFAULT 'OTHER';

-- CreateIndex
CREATE UNIQUE INDEX "customers_asaasCustomerId_key" ON "customers"("asaasCustomerId");

-- CreateIndex
CREATE INDEX "payments_externalReference_idx" ON "payments"("externalReference");
