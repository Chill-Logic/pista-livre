-- Juros da dívida agora também podem ser AO MÊS (correndo enquanto não quitada),
-- além do acréscimo único sobre o valor original. Default TOTAL preserva a
-- leitura das dívidas que já existem.
CREATE TYPE "DebtInterestPeriod" AS ENUM ('TOTAL', 'MONTHLY');

ALTER TABLE "debts"
  ADD COLUMN "interestPeriod" "DebtInterestPeriod" NOT NULL DEFAULT 'TOTAL';
