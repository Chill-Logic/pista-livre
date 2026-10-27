-- Anexos do débito do cliente (termo de acordo, orçamento, B.O.). Valor novo
-- de enum em migration própria: o PG não deixa usá-lo na mesma transação.
ALTER TYPE "DocumentOwnerType" ADD VALUE 'CUSTOMER_DEBT';
