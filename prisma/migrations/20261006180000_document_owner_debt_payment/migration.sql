-- Comprovante do pagamento de uma dívida da empresa (pix que devolvemos ao
-- credor). Valor novo no enum vai sozinho na migration: o Postgres não deixa
-- usá-lo na MESMA transação que o cria — as categorias entram pelo seed-config.
ALTER TYPE "DocumentOwnerType" ADD VALUE 'DEBT_PAYMENT';
