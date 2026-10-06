-- Combinado em parcelas: quantas são. O plano (valor e datas) é DERIVADO —
-- total ÷ parcelas, a 1ª no próprio dia combinado e as demais de mês em mês —,
-- e quem marca parcela como paga continua sendo o DebtPayment. Default 1
-- (à vista) preserva as dívidas que já existem.
ALTER TABLE "debts" ADD COLUMN "installments" INTEGER NOT NULL DEFAULT 1;
