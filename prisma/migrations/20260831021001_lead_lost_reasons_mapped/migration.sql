-- Motivos de perda mapeados (checkboxes) p/ relatório.
ALTER TABLE "leads" ADD COLUMN "lostReasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
