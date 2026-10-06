-- Uma dívida pode ter N credores (um casal que emprestou junto, dois sócios).
-- O credor sai das colunas da dívida e vira linha própria; o valor NÃO é
-- rateado — a obrigação segue única, estes são os nomes por trás dela.
CREATE TABLE "debt_lenders" (
    "id" TEXT NOT NULL,
    "debtId" TEXT NOT NULL,
    "type" "DebtLenderType" NOT NULL,
    "customerId" TEXT,
    "supplierId" TEXT,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "debt_lenders_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "debt_lenders_debtId_idx" ON "debt_lenders"("debtId");
CREATE INDEX "debt_lenders_customerId_idx" ON "debt_lenders"("customerId");
CREATE INDEX "debt_lenders_supplierId_idx" ON "debt_lenders"("supplierId");
CREATE INDEX "debt_lenders_userId_idx" ON "debt_lenders"("userId");

ALTER TABLE "debt_lenders" ADD CONSTRAINT "debt_lenders_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "debt_lenders" ADD CONSTRAINT "debt_lenders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "debt_lenders" ADD CONSTRAINT "debt_lenders_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "debt_lenders" ADD CONSTRAINT "debt_lenders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Migra o credor que já existia: cada dívida vira uma linha (gen_random_uuid()
-- vem do pgcrypto embutido no PG 13+; o id só precisa ser único).
INSERT INTO "debt_lenders" ("id", "debtId", "type", "customerId", "supplierId", "userId", "name", "createdAt")
SELECT
  gen_random_uuid()::text,
  "id",
  "lenderType",
  "lenderCustomerId",
  "lenderSupplierId",
  "lenderUserId",
  "lenderName",
  "createdAt"
FROM "debts";

ALTER TABLE "debts" DROP CONSTRAINT IF EXISTS "debts_lenderCustomerId_fkey";
ALTER TABLE "debts" DROP CONSTRAINT IF EXISTS "debts_lenderSupplierId_fkey";
ALTER TABLE "debts" DROP CONSTRAINT IF EXISTS "debts_lenderUserId_fkey";
DROP INDEX IF EXISTS "debts_lenderCustomerId_idx";
DROP INDEX IF EXISTS "debts_lenderSupplierId_idx";
DROP INDEX IF EXISTS "debts_lenderUserId_idx";

ALTER TABLE "debts"
  DROP COLUMN "lenderType",
  DROP COLUMN "lenderCustomerId",
  DROP COLUMN "lenderSupplierId",
  DROP COLUMN "lenderUserId",
  DROP COLUMN "lenderName";
