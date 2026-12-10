-- Uma cobrança de aluguel da SÉRIE por locação e dia de vigência, garantido
-- pelo banco (antes só um "existe? então cria", que corrida/duplo clique
-- furava). Duplicatas que já existam NÃO quebram a criação do índice: só a
-- mais antiga de cada (locação, dia) recebe o rentDay; as outras ficam NULL
-- (fora da deduplicação, como um "Emitir mesmo assim"). Idempotente.
WITH ranked AS (
  SELECT "id",
         ROW_NUMBER() OVER (
           PARTITION BY "rentalId", (COALESCE("referenceDate", "dueDate"))::date
           ORDER BY "createdAt", "id"
         ) AS rn
  FROM "payments"
  WHERE "purpose" = 'RENT'
    AND "rentalId" IS NOT NULL
    AND COALESCE("referenceDate", "dueDate") IS NOT NULL
)
UPDATE "payments" p
SET "rentDay" = (COALESCE(p."referenceDate", p."dueDate"))::date
FROM ranked r
WHERE p."id" = r."id"
  AND r.rn = 1
  AND p."rentDay" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "payments" q
    WHERE q."rentalId" = p."rentalId"
      AND q."rentDay" = (COALESCE(p."referenceDate", p."dueDate"))::date
  );

CREATE UNIQUE INDEX IF NOT EXISTS "payments_rental_rent_day_key"
  ON "payments" ("rentalId", "rentDay")
  WHERE "rentDay" IS NOT NULL;
