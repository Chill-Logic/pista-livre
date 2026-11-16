-- Link público de pagamento do saldo devedor (checkout PIX/cartão).
CREATE TYPE "PaymentLinkStatus" AS ENUM ('OPEN', 'PAID', 'CANCELED');

CREATE TABLE "payment_links" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "rentalId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "description" TEXT NOT NULL,
    "referenceDate" TEXT NOT NULL,
    "status" "PaymentLinkStatus" NOT NULL DEFAULT 'OPEN',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "pixPaymentId" TEXT,
    "paidMethod" TEXT,
    "paidAt" TIMESTAMP(3),
    "installments" INTEGER,
    "grossAmount" DECIMAL(12,2),
    "cardExternalId" TEXT,
    "cardLast4" TEXT,
    "cardBrand" TEXT,
    "cardPaymentId" TEXT,
    "groupedCharges" JSONB NOT NULL DEFAULT '[]',
    "failedCardAttempts" INTEGER NOT NULL DEFAULT 0,
    "renewCount" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" TEXT,
    "canceledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_links_token_key" ON "payment_links"("token");
CREATE INDEX "payment_links_rentalId_idx" ON "payment_links"("rentalId");
