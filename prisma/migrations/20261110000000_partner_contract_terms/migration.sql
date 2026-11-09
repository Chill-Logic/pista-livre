-- Termos do contrato do parceiro: recorrência do repasse, quem paga cada despesa
-- e, por veículo, o valor e a recorrência da locação oferecida.
CREATE TYPE "PartnerPayoutFrequency" AS ENUM ('WEEKLY', 'BIWEEKLY', 'MONTHLY');
CREATE TYPE "PartnerCostPayer" AS ENUM ('COMPANY', 'PARTNER', 'RENTER');

ALTER TABLE "partner_contracts"
  ADD COLUMN "payoutFrequency" "PartnerPayoutFrequency" NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN "payoutWeekday" INTEGER,
  ADD COLUMN "maintenancePaidBy" "PartnerCostPayer" NOT NULL DEFAULT 'COMPANY',
  ADD COLUMN "insurancePaidBy" "PartnerCostPayer" NOT NULL DEFAULT 'COMPANY',
  ADD COLUMN "trackerPaidBy" "PartnerCostPayer" NOT NULL DEFAULT 'COMPANY',
  ADD COLUMN "taxesPaidBy" "PartnerCostPayer" NOT NULL DEFAULT 'COMPANY',
  ADD COLUMN "finesPaidBy" "PartnerCostPayer" NOT NULL DEFAULT 'RENTER';

ALTER TABLE "partner_contract_vehicles"
  ADD COLUMN "offerRate" DECIMAL(10,2),
  ADD COLUMN "offerRatePeriod" "RatePeriod";
