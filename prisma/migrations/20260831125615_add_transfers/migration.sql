-- Transfers: platform-emitted pix-out (avulso ou reembolso). Aditivo (mão), pois
-- as FKs de companyId vivem em SQL cru (Fatia 3) e o `migrate diff` tentaria
-- dropá-las. Só o que é novo entra aqui.

-- CreateEnum
CREATE TYPE "TransferSourceAccount" AS ENUM ('INTER', 'ASAAS', 'C6');

-- CreateEnum
CREATE TYPE "TransferPurpose" AS ENUM ('ADHOC', 'REIMBURSEMENT');

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('PROCESSING', 'DONE', 'FAILED');

-- CreateTable
CREATE TABLE "transfers" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "sourceAccount" "TransferSourceAccount" NOT NULL,
    "purpose" "TransferPurpose" NOT NULL DEFAULT 'ADHOC',
    "amount" DECIMAL(10,2) NOT NULL,
    "pixKey" TEXT NOT NULL,
    "pixKeyType" "PixKeyType" NOT NULL,
    "pixOwnerName" TEXT,
    "description" TEXT NOT NULL,
    "customerId" TEXT,
    "reimbursementRequestId" TEXT,
    "externalTransferId" TEXT,
    "endToEnd" TEXT,
    "status" "TransferStatus" NOT NULL DEFAULT 'PROCESSING',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "transfers_reimbursementRequestId_key" ON "transfers"("reimbursementRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "transfers_externalTransferId_key" ON "transfers"("externalTransferId");

-- CreateIndex
CREATE INDEX "transfers_customerId_idx" ON "transfers"("customerId");

-- CreateIndex
CREATE INDEX "transfers_status_idx" ON "transfers"("status");

-- CreateIndex
CREATE INDEX "transfers_companyId_idx" ON "transfers"("companyId");

-- AddForeignKey (soft links, como o padrão da Fatia 3 — FK em SQL cru)
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
