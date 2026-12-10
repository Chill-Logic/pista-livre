-- Conciliação: qual linha do extrato do banco virou qual registro, e a chave
-- estável das linhas do Inter. Só colunas novas (nullable/default): nada do que
-- já existe muda. Registros antigos ficam com bankKey NULL (a conciliação usa a
-- regra antiga de "mesmo cliente, dia e valor" só para eles) e as notas antigas
-- continuam sob a chave composta, achadas pela leitura que aceita as duas.

-- A linha do extrato que deu a baixa nesta cobrança (única: um pix, uma baixa).
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "bankKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "payments_bankKey_key" ON "payments"("bankKey");

-- A linha do extrato que este pix registrado é (única: uma linha, um pix).
ALTER TABLE "rent_receipts" ADD COLUMN IF NOT EXISTS "bankKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "rent_receipts_bankKey_key" ON "rent_receipts"("bankKey");

-- Notas do extrato: marca interna gravada pelo sistema e a chave antiga da linha.
ALTER TABLE "statement_notes" ADD COLUMN IF NOT EXISTS "internalAuto" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "statement_notes" ADD COLUMN IF NOT EXISTS "legacyKey" TEXT;
CREATE INDEX IF NOT EXISTS "statement_notes_source_legacyKey_idx" ON "statement_notes"("source", "legacyKey");
