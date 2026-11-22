-- O veículo do contrato de parceiro passa a ter o valor oferecido por
-- recorrência (semanal e/ou mensal). Aditivo; o par antigo (offerRate +
-- offerRatePeriod) continua e espelha o mensal, senão o semanal.
ALTER TABLE "partner_contract_vehicles" ADD COLUMN "offerWeekly" DECIMAL(10,2);
ALTER TABLE "partner_contract_vehicles" ADD COLUMN "offerMonthly" DECIMAL(10,2);
UPDATE "partner_contract_vehicles" SET "offerWeekly" = "offerRate" WHERE "offerRatePeriod" = 'WEEKLY';
UPDATE "partner_contract_vehicles" SET "offerMonthly" = "offerRate" WHERE "offerRatePeriod" = 'MONTHLY';
