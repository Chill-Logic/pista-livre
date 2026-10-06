-- Anexo do próprio empréstimo (contrato de mútuo, nota promissória, comprovante
-- do dinheiro entrando) — o pagamento já tinha o seu (DEBT_PAYMENT). Valor novo
-- de enum vai sozinho: o Postgres não deixa usá-lo na mesma transação.
ALTER TYPE "DocumentOwnerType" ADD VALUE 'DEBT';
