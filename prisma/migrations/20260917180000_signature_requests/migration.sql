-- Assinatura eletrônica: pedido LOCAL primeiro, provedor por último.
--
-- SQL aditivo escrito à mão (o `migrate diff` contra este banco quer dropar as
-- FKs de companyId da Fatia 3, que vivem só no SQL cru — sem @relation no
-- schema de propósito). Aqui entra SOMENTE o que é desta feature.

-- CreateEnum
CREATE TYPE "SignatureRequestStatus" AS ENUM ('DRAFT', 'SENT', 'SIGNED', 'REFUSED', 'CANCELED');

-- CreateEnum
CREATE TYPE "SignerRole" AS ENUM ('SIGN', 'PARTY', 'CONTRACTOR');

-- CreateEnum
CREATE TYPE "SignerChannel" AS ENUM ('EMAIL', 'WHATSAPP', 'SMS', 'NONE');

-- CreateEnum
CREATE TYPE "SignatureSignerStatus" AS ENUM ('PENDING', 'SIGNED', 'REFUSED');

-- CreateTable
CREATE TABLE "signature_requests" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "SignatureRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "message" TEXT,
    "deadlineAt" TIMESTAMP(3),
    "remindInterval" INTEGER NOT NULL DEFAULT 3,
    "autoClose" BOOLEAN NOT NULL DEFAULT true,
    "provider" TEXT,
    "externalId" TEXT,
    "sentAt" TIMESTAMP(3),
    "signedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signature_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signature_request_signers" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "documentation" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "order" INTEGER NOT NULL DEFAULT 1,
    "role" "SignerRole" NOT NULL DEFAULT 'SIGN',
    "notify" "SignerChannel" NOT NULL DEFAULT 'EMAIL',
    "auth" "SignerChannel" NOT NULL DEFAULT 'EMAIL',
    "status" "SignatureSignerStatus" NOT NULL DEFAULT 'PENDING',
    "customerId" TEXT,
    "userId" TEXT,
    "externalId" TEXT,
    "signedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signature_request_signers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "signature_requests_documentId_idx" ON "signature_requests"("documentId");

-- CreateIndex
CREATE INDEX "signature_requests_status_idx" ON "signature_requests"("status");

-- CreateIndex
CREATE INDEX "signature_requests_externalId_idx" ON "signature_requests"("externalId");

-- CreateIndex
CREATE INDEX "signature_requests_companyId_idx" ON "signature_requests"("companyId");

-- Um pedido VIVO por documento (rascunho ou em assinatura). Índice parcial —
-- depois de assinado/recusado/cancelado, o mesmo PDF pode receber outro pedido.
-- O serviço também valida, mas a garantia real é aqui.
CREATE UNIQUE INDEX "signature_requests_document_live_idx"
    ON "signature_requests"("documentId")
    WHERE "status" IN ('DRAFT', 'SENT');

-- CreateIndex
CREATE INDEX "signature_request_signers_requestId_idx" ON "signature_request_signers"("requestId");

-- AddForeignKey
ALTER TABLE "signature_request_signers" ADD CONSTRAINT "signature_request_signers_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "signature_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- FK do documento: no SQL cru, como as demais da Fatia 3 (sem @relation no
-- schema). Apagar o PDF leva o pedido junto — sem pedido órfão apontando p/ nada.
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- FK de empresa, idem Fatia 3.
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
