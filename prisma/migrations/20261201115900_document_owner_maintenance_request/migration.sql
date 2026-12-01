-- Dono novo de documento: foto do painel e fotos do pedido de manutenção.
-- Migration própria (o valor novo não pode ser usado na mesma transação).
ALTER TYPE "DocumentOwnerType" ADD VALUE 'MAINTENANCE_REQUEST';
