-- O PDF do contrato do parceiro (montado no editor com a IA) é um Document próprio.
ALTER TYPE "DocumentOwnerType" ADD VALUE 'PARTNER_CONTRACT';

ALTER TABLE "partner_contracts" ADD COLUMN "documentId" TEXT;
ALTER TABLE "partner_contracts" ADD COLUMN "documentGeneratedAt" TIMESTAMP(3);
