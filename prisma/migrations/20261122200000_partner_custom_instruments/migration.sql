-- "Outro termo": o contrato de parceiro pode ter vários termos livres, cada um
-- com nome. O termo de aporte continua no máximo um por contrato (regra no
-- serviço). Aditivo, exceto a troca do índice único por um índice simples.
ALTER TABLE "partner_contract_instruments" ADD COLUMN "title" TEXT;
DROP INDEX "partner_contract_instruments_contractId_kind_key";
CREATE INDEX "partner_contract_instruments_contractId_idx" ON "partner_contract_instruments"("contractId");
