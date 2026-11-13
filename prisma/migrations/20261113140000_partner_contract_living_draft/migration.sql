-- Rascunho vivo do contrato de parceiro: o mesmo ContractDraft da locação
-- (editor + chat + MCP no mesmo texto, com versões e desfazer) passa a ter
-- dono "contrato de parceiro". E o cenário da calculadora fica salvo no
-- contrato (não é termo: é a nota de trabalho que o chat e a tela dividem).
ALTER TABLE "contract_drafts" ADD COLUMN "partnerContractId" TEXT,
ALTER COLUMN "rentalId" DROP NOT NULL,
ALTER COLUMN "templateId" DROP NOT NULL;

ALTER TABLE "partner_contracts" ADD COLUMN "calculatorScenario" JSONB;

CREATE UNIQUE INDEX "contract_drafts_partnerContractId_key" ON "contract_drafts"("partnerContractId");

ALTER TABLE "contract_drafts" ADD CONSTRAINT "contract_drafts_partnerContractId_fkey" FOREIGN KEY ("partnerContractId") REFERENCES "partner_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
