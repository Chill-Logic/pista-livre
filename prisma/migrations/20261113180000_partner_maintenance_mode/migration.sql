-- Repasse fixo: como o custo real da manutenção chega ao proprietário
-- (COST_SHARE = X% do custo; COST_PLUS_FEE = custo + X%). Os contratos FIXED
-- existentes passam a ser "parte do custo" (a regra antiga, % do repasse, saiu).
ALTER TABLE "partner_contracts" ADD COLUMN "maintenanceMode" TEXT;
UPDATE "partner_contracts" SET "maintenanceMode" = 'COST_SHARE' WHERE "payoutMode" = 'FIXED';
