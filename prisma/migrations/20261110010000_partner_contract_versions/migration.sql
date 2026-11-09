-- Proposta de contrato versionada: o parceiro aceita uma versão na área dele.
CREATE TYPE "PartnerProposalStatus" AS ENUM ('PROPOSED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'SUPERSEDED');

ALTER TABLE "partner_contracts" ADD COLUMN "acceptedVersionId" TEXT;

CREATE TABLE "partner_contract_versions" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "PartnerProposalStatus" NOT NULL DEFAULT 'PROPOSED',
    "terms" JSONB NOT NULL,
    "bodyHtml" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "proposedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "decidedIp" TEXT,
    "decidedUserAgent" TEXT,
    "signatureRequestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_contract_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "partner_contract_versions_contractId_number_key" ON "partner_contract_versions"("contractId", "number");
CREATE INDEX "partner_contract_versions_contractId_idx" ON "partner_contract_versions"("contractId");
ALTER TABLE "partner_contract_versions" ADD CONSTRAINT "partner_contract_versions_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "partner_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
