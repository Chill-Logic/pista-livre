-- Cobrança do link do saldo devedor ganha finalidade própria (antes era RENT e
-- passava por "última cobrança de aluguel" da automação). Valor novo de enum
-- em migration própria (o Postgres não deixa usá-lo na mesma transação).
ALTER TYPE "PaymentPurpose" ADD VALUE IF NOT EXISTS 'BALANCE';
