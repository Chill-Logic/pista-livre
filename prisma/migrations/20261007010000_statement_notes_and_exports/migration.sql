-- Extrato: NOSSA descrição por lançamento + histórico de exportações.
--
-- O extrato continua read-through (Asaas/Inter ao vivo, sem espelho). O que
-- persiste aqui é só o que é nosso: o texto que a gestão escreve para a linha
-- (statement_notes, casado pela CHAVE da transação) e o arquivo .xlsx que já
-- foi gerado (statement_exports), para ser rebaixado igualzinho depois.
CREATE TYPE "StatementSourceKind" AS ENUM ('ASAAS', 'INTER');

CREATE TABLE "statement_notes" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "source" "StatementSourceKind" NOT NULL,
    "transactionKey" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "transactionDate" TIMESTAMP(3),
    "amount" DECIMAL(12,2),
    "originalDescription" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "statement_notes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "statement_notes_source_transactionKey_key" ON "statement_notes"("source", "transactionKey");
CREATE INDEX "statement_notes_companyId_idx" ON "statement_notes"("companyId");

ALTER TABLE "statement_notes" ADD CONSTRAINT "statement_notes_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "statement_notes" ADD CONSTRAINT "statement_notes_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "statement_exports" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "source" "StatementSourceKind" NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "exportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fileName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "size" INTEGER NOT NULL,
    "createdByUserId" TEXT,
    "createdByName" TEXT,

    CONSTRAINT "statement_exports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "statement_exports_companyId_idx" ON "statement_exports"("companyId");
CREATE INDEX "statement_exports_exportedAt_idx" ON "statement_exports"("exportedAt");

ALTER TABLE "statement_exports" ADD CONSTRAINT "statement_exports_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "statement_exports" ADD CONSTRAINT "statement_exports_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
