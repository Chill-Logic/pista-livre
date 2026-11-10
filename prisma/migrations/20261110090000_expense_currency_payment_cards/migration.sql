-- Moeda, método de pagamento e cartões nas contas da empresa (custo fixo e
-- despesa avulsa) + cotação guardada. Tudo aditivo: o que existe fica em BRL.

-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('BRL', 'USD', 'EUR');

-- CreateEnum
CREATE TYPE "ExpensePaymentMethod" AS ENUM ('PIX', 'BOLETO', 'CREDIT_CARD', 'DEBIT_CARD', 'AUTO_DEBIT', 'TRANSFER', 'CASH');

-- CreateEnum
CREATE TYPE "PaymentCardHolder" AS ENUM ('COMPANY', 'USER');

-- CreateTable
CREATE TABLE "payment_cards" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lastDigits" TEXT,
    "holderType" "PaymentCardHolder" NOT NULL DEFAULT 'COMPANY',
    "holderUserId" TEXT,
    "foreignSurchargePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exchange_rates" (
    "id" TEXT NOT NULL,
    "currency" "Currency" NOT NULL,
    "rate" DECIMAL(12,6) NOT NULL,
    "quotedAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "currency" "Currency" NOT NULL DEFAULT 'BRL',
ADD COLUMN     "paymentCardId" TEXT,
ADD COLUMN     "paymentMethod" "ExpensePaymentMethod";

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "currency" "Currency" NOT NULL DEFAULT 'BRL',
ADD COLUMN     "exchangeRate" DECIMAL(12,6),
ADD COLUMN     "foreignAmount" DECIMAL(10,2),
ADD COLUMN     "paymentCardId" TEXT,
ADD COLUMN     "paymentMethod" "ExpensePaymentMethod";

-- CreateIndex
CREATE INDEX "payment_cards_companyId_idx" ON "payment_cards"("companyId");

-- CreateIndex
CREATE INDEX "exchange_rates_currency_fetchedAt_idx" ON "exchange_rates"("currency", "fetchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "exchange_rates_currency_quotedAt_source_key" ON "exchange_rates"("currency", "quotedAt", "source");

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_paymentCardId_fkey" FOREIGN KEY ("paymentCardId") REFERENCES "payment_cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paymentCardId_fkey" FOREIGN KEY ("paymentCardId") REFERENCES "payment_cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_cards" ADD CONSTRAINT "payment_cards_holderUserId_fkey" FOREIGN KEY ("holderUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
