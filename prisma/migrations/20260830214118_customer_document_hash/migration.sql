-- CPF em repouso: coluna passa a guardar ciphertext (AES-256-GCM) e a unicidade
-- migra do valor cru para um blind index (HMAC determinístico do CPF).
ALTER TABLE "customers" ADD COLUMN "documentHash" TEXT;

-- Ciphertext usa IV aleatório → unique no valor cru não faz mais sentido.
DROP INDEX "customers_document_key";

-- Unicidade/lookup por CPF agora via blind index (nullable: múltiplos NULL são
-- distintos no Postgres, então as linhas antigas não conflitam até o backfill).
CREATE UNIQUE INDEX "customers_documentHash_key" ON "customers"("documentHash");
