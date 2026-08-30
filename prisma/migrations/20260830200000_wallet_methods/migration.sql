-- CreateEnum
CREATE TYPE "WalletMethodType" AS ENUM ('PIX', 'CARD');

-- CreateTable
CREATE TABLE "wallet_methods" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" "WalletMethodType" NOT NULL DEFAULT 'PIX',
    "label" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "pixKey" TEXT,
    "pixKeyType" "PixKeyType",
    "ownerName" TEXT,
    "ownerDocument" TEXT,
    "bank" TEXT,
    "validatedAt" TIMESTAMP(3),
    "cardToken" TEXT,
    "cardBrand" TEXT,
    "cardLast4" TEXT,
    "cardHolder" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wallet_methods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "wallet_methods_customerId_idx" ON "wallet_methods"("customerId");

-- AddForeignKey
ALTER TABLE "wallet_methods" ADD CONSTRAINT "wallet_methods_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
