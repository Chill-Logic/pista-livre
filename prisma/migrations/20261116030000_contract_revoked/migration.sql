-- Contrato reemitido: o anterior do mesmo tipo vira "revogado" quando o novo é assinado.
ALTER TYPE "ContractStatus" ADD VALUE 'REVOKED';
ALTER TABLE "contracts" ADD COLUMN "revokedAt" TIMESTAMP(3);
ALTER TABLE "contracts" ADD COLUMN "revokedByContractId" TEXT;
