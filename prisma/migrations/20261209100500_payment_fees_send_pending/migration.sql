-- 1) feesIncluded: taxas avulsas somadas ao valor (condutor adicional) saem de
--    surchargeIncluded (que volta a ser só a multa/juros embutidos do link do
--    saldo). 2) sendPending: cobrança reservada aqui antes de ir ao Asaas.
-- 3) rentDay: dia de vigência do aluguel da série (dedup; índice na próxima).
ALTER TABLE "payments" ADD COLUMN "feesIncluded" DECIMAL(12,2),
ADD COLUMN "rentDay" DATE,
ADD COLUMN "sendPending" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: as cobranças que já levaram taxa de condutor adicional são
-- identificáveis pelo próprio condutor (additionalDrivers[].feePaymentId, com
-- feeStatus APPLIED). A taxa tinha sido somada em surchargeIncluded: move para
-- feesIncluded e tira de lá. Idempotente (só onde feesIncluded ainda é NULL).
WITH fees AS (
  SELECT d->>'feePaymentId' AS "paymentId",
         SUM((d->>'feeAmount')::numeric) AS "amount"
  FROM "rentals" r
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(r."additionalDrivers") = 'array' THEN r."additionalDrivers" ELSE '[]'::jsonb END
  ) d
  WHERE d->>'feeStatus' = 'APPLIED'
    AND COALESCE(d->>'feePaymentId', '') <> ''
    AND COALESCE((d->>'feeAmount')::numeric, 0) > 0
  GROUP BY 1
)
UPDATE "payments" p
SET "feesIncluded" = f."amount",
    "surchargeIncluded" = NULLIF(GREATEST(COALESCE(p."surchargeIncluded", 0) - f."amount", 0), 0)
FROM fees f
WHERE p."id" = f."paymentId"
  AND p."feesIncluded" IS NULL;
