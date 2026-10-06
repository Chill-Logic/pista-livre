-- Os juros por período podem incidir sobre o valor emprestado (PRINCIPAL, do
-- começo ao fim) ou sobre o saldo devedor (OUTSTANDING, em que cada pagamento
-- reduz o que rende daí em diante). Default PRINCIPAL preserva a leitura das
-- dívidas que já existem.
CREATE TYPE "DebtInterestBase" AS ENUM ('PRINCIPAL', 'OUTSTANDING');

ALTER TABLE "debts"
  ADD COLUMN "interestBase" "DebtInterestBase" NOT NULL DEFAULT 'PRINCIPAL';
