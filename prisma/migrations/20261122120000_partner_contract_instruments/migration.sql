-- Outros documentos do contrato de parceiro (termo de aporte), cada um com o
-- seu texto vivo e o seu PDF; a versão da proposta congela todos e o pedido de
-- assinatura leva todos no mesmo envelope. Tudo aditivo.
CREATE TABLE "partner_contract_instruments" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "documentId" TEXT,
    "documentGeneratedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "partner_contract_instruments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "partner_contract_instruments_contractId_kind_key" ON "partner_contract_instruments"("contractId", "kind");
ALTER TABLE "partner_contract_instruments" ADD CONSTRAINT "partner_contract_instruments_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "partner_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "contract_drafts" ADD COLUMN "partnerInstrumentId" TEXT;
CREATE UNIQUE INDEX "contract_drafts_partnerInstrumentId_key" ON "contract_drafts"("partnerInstrumentId");
ALTER TABLE "contract_drafts" ADD CONSTRAINT "contract_drafts_partnerInstrumentId_fkey" FOREIGN KEY ("partnerInstrumentId") REFERENCES "partner_contract_instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "partner_contract_versions" ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "signature_requests" ADD COLUMN "attachedDocumentIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
