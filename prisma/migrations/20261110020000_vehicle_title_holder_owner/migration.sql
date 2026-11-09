-- Titular (nome no documento) e proprietário do veículo; null = a empresa.
ALTER TABLE "vehicles" ADD COLUMN "titleHolderPartnerId" TEXT;
ALTER TABLE "vehicles" ADD COLUMN "ownerPartnerId" TEXT;

ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_titleHolderPartnerId_fkey" FOREIGN KEY ("titleHolderPartnerId") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_ownerPartnerId_fkey" FOREIGN KEY ("ownerPartnerId") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Veículos já em contrato de parceiro (não encerrado, sem saída): o proprietário
-- é o parceiro; na administração ele também é o titular.
UPDATE "vehicles" v
SET "ownerPartnerId" = c."partnerId",
    "titleHolderPartnerId" = CASE WHEN c."type" = 'MANAGEMENT' THEN c."partnerId" ELSE NULL END
FROM "partner_contract_vehicles" l
JOIN "partner_contracts" c ON c."id" = l."contractId"
WHERE l."vehicleId" = v."id" AND l."leftAt" IS NULL AND c."status" <> 'ENDED';
