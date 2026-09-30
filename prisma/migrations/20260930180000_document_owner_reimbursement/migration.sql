-- Dono de documento para o PEDIDO DE REEMBOLSO: o cliente pode anexar o
-- recibo/comprovante no próprio pedido (antes o comprovante só existia preso a
-- uma manutenção). Migration própria: PG não deixa usar o valor novo na mesma
-- transação em que ele é criado.
ALTER TYPE "DocumentOwnerType" ADD VALUE IF NOT EXISTS 'REIMBURSEMENT';
