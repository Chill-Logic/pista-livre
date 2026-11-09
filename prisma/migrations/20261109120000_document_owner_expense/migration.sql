-- Comprovantes dos lançamentos de despesa (conta do mês). Valor novo de enum
-- em migration própria: o PG não deixa usá-lo na mesma transação.
ALTER TYPE "DocumentOwnerType" ADD VALUE 'EXPENSE';
