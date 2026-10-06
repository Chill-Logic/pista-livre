-- Juros também podem ser AO ANO. Valor novo de enum vai sozinho na migration:
-- o Postgres não deixa usá-lo na mesma transação que o cria.
ALTER TYPE "DebtInterestPeriod" ADD VALUE 'YEARLY';
