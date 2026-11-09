-- Área do parceiro: parceiros (pessoa ou empresa), contratos e motos de cada contrato.

CREATE TYPE "PartnerDocumentType" AS ENUM ('CPF', 'CNPJ');

CREATE TYPE "PartnerContractType" AS ENUM ('INVESTMENT', 'MANAGEMENT');

CREATE TYPE "PartnerContributionType" AS ENUM ('ASSETS', 'CASH');

CREATE TYPE "PartnerShareBase" AS ENUM ('REVENUE', 'PROFIT');

CREATE TYPE "PartnerContractStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ENDED');

CREATE TABLE "partners" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tradeName" TEXT,
    "documentType" "PartnerDocumentType" NOT NULL,
    "document" TEXT NOT NULL,
    "documentHash" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "pixKey" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "passwordHash" TEXT,
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    "lastLoginAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "partner_contracts" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "type" "PartnerContractType" NOT NULL,
    "status" "PartnerContractStatus" NOT NULL DEFAULT 'DRAFT',
    "contributionType" "PartnerContributionType",
    "contributionAmount" DECIMAL(12,2),
    "contributionDate" TIMESTAMP(3),
    "shareBase" "PartnerShareBase",
    "sharePercent" DECIMAL(5,2),
    "adminFeePercent" DECIMAL(5,2),
    "adminFeeFixed" DECIMAL(10,2),
    "payoutDay" INTEGER,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_contracts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "partner_contract_vehicles" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "acquisitionValue" DECIMAL(12,2),
    "joinedAt" TIMESTAMP(3) NOT NULL,
    "leftAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_contract_vehicles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "partners_documentHash_key" ON "partners"("documentHash");

CREATE UNIQUE INDEX "partners_email_key" ON "partners"("email");

CREATE INDEX "partners_companyId_idx" ON "partners"("companyId");

CREATE UNIQUE INDEX "partner_contracts_code_key" ON "partner_contracts"("code");

CREATE INDEX "partner_contracts_partnerId_idx" ON "partner_contracts"("partnerId");

CREATE INDEX "partner_contracts_companyId_idx" ON "partner_contracts"("companyId");

CREATE INDEX "partner_contract_vehicles_contractId_idx" ON "partner_contract_vehicles"("contractId");

CREATE INDEX "partner_contract_vehicles_vehicleId_idx" ON "partner_contract_vehicles"("vehicleId");

ALTER TABLE "partner_contracts" ADD CONSTRAINT "partner_contracts_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "partner_contract_vehicles" ADD CONSTRAINT "partner_contract_vehicles_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "partner_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "partner_contract_vehicles" ADD CONSTRAINT "partner_contract_vehicles_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Escopo de empresa (Fatia 3): FK no SQL, como nas outras tabelas.
ALTER TABLE "partners" ADD CONSTRAINT "partners_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "partner_contracts" ADD CONSTRAINT "partner_contracts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
