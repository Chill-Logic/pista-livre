-- Retirada do veículo: o aluguel passa a contar dela, não da assinatura.
ALTER TABLE "rentals" ADD COLUMN "handoverAt" TIMESTAMP(3);
ALTER TABLE "rentals" ADD COLUMN "handoverByUserId" TEXT;
ALTER TABLE "rentals" ADD COLUMN "handoverInspectionId" TEXT;
ALTER TABLE "rentals" ADD COLUMN "handoverWithoutInspection" BOOLEAN;

-- Locações que já andam (ativas ou devolvidas): a retirada é a assinatura do
-- contrato (decisão do dono, 2026-11-15), nunca antes do início do contrato.
-- Retroativa (MANUAL) ou sem contrato assinado: o início.
UPDATE "rentals" r
SET "handoverAt" = CASE
  WHEN r."source" = 'MANUAL' THEN r."startDate"
  ELSE GREATEST(
    r."startDate",
    COALESCE(
      (
        SELECT ((MIN(c."signedAt") AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date::timestamp
        FROM "contracts" c
        WHERE c."rentalId" = r."id" AND c."signedAt" IS NOT NULL
      ),
      r."startDate"
    )
  )
END
WHERE r."status" IN ('ACTIVE', 'RETURNED');

-- Assinou e ainda não retirou: o veículo fica "Reservado" (antes era "Alugado").
UPDATE "vehicles" v
SET "status" = 'RESERVED'
FROM "rentals" r
WHERE r."vehicleId" = v."id"
  AND r."source" = 'SYSTEM'
  AND r."status" IN ('SIGNED', 'AWAITING_CAUTION', 'AWAITING_DELIVERY')
  AND v."status" = 'RENTED';
