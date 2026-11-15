-- Quem gerou, revisou e enviou: contrato e pedido de assinatura (aditivo).
ALTER TABLE "contracts" ADD COLUMN "generatedByUserId" TEXT, ADD COLUMN "reviewedByUserId" TEXT, ADD COLUMN "reviewedAt" TIMESTAMP(3), ADD COLUMN "reviewWarnings" JSONB;
ALTER TABLE "signature_requests" ADD COLUMN "reviewedByUserId" TEXT, ADD COLUMN "reviewedAt" TIMESTAMP(3), ADD COLUMN "sentByUserId" TEXT;
