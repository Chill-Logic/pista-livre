-- Acerta o status dos veículos que estão em locações em andamento (regra de 2026-11-12):
-- assinada em diante = Alugado; antes da assinatura com algum pagamento = Reservado; sem = Em contratação.
-- Só locações do sistema (não retroativas) e só veículos que o fluxo de locação move
-- (Disponível/Alugado): manutenção e inativo ficam como estão.
UPDATE "vehicles" v
SET "status" = sub."target"::"VehicleStatus", "updatedAt" = now()
FROM (
  SELECT DISTINCT ON (r."vehicleId")
    r."vehicleId",
    CASE
      WHEN r."status" IN ('SIGNED', 'AWAITING_CAUTION', 'AWAITING_DELIVERY', 'ACTIVE') THEN 'RENTED'
      WHEN EXISTS (
        SELECT 1 FROM "payments" p
        WHERE p."rentalId" = r."id" AND (p."paidValue" > 0 OR p."status" IN ('RECEIVED', 'CONFIRMED'))
      ) OR EXISTS (SELECT 1 FROM "rent_receipts" rr WHERE rr."rentalId" = r."id") THEN 'RESERVED'
      ELSE 'IN_CONTRACTING'
    END AS "target",
    CASE
      WHEN r."status" IN ('SIGNED', 'AWAITING_CAUTION', 'AWAITING_DELIVERY', 'ACTIVE') THEN 0
      ELSE 1
    END AS "rank"
  FROM "rentals" r
  WHERE r."source" = 'SYSTEM'
    AND r."status" IN ('RESERVED', 'CONTRACT_PENDING', 'SIGNED', 'AWAITING_CAUTION', 'AWAITING_DELIVERY', 'ACTIVE')
  ORDER BY r."vehicleId", "rank", r."createdAt" DESC
) sub
WHERE v."id" = sub."vehicleId"
  AND v."status" IN ('AVAILABLE', 'RENTED')
  AND v."status"::text <> sub."target";
