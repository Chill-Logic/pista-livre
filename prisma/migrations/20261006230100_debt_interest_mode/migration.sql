-- Juros por período podem ser simples (sempre sobre o valor original) ou
-- compostos (sobre o saldo acumulado). Default SIMPLE preserva a leitura das
-- dívidas que já existem.
CREATE TYPE "DebtInterestMode" AS ENUM ('SIMPLE', 'COMPOUND');

ALTER TABLE "debts"
  ADD COLUMN "interestMode" "DebtInterestMode" NOT NULL DEFAULT 'SIMPLE';
