-- Vigência que a cobrança de aluguel paga, quando difere do vencimento (ex.:
-- a diária do feriado regerada para vencer no dia seguinte). null = o próprio
-- vencimento.
ALTER TABLE "payments" ADD COLUMN "referenceDate" TIMESTAMP(3);
