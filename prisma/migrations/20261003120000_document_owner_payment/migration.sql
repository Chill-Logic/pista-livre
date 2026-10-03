-- Dono de documento para a COBRANÇA: comprovante de pix, recibo, nota — o que
-- prova um pagamento, sobretudo o que entra fora do Asaas (pix direto).
-- Migration própria: PG não deixa usar o valor novo na mesma transação em que
-- ele é criado.
ALTER TYPE "DocumentOwnerType" ADD VALUE IF NOT EXISTS 'PAYMENT';
