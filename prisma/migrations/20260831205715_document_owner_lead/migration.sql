-- Novo owner de documento p/ a Proposta de locação (minuta) anexada ao lead.
-- Migration própria: PG não deixa usar o valor novo na mesma transação.
ALTER TYPE "DocumentOwnerType" ADD VALUE IF NOT EXISTS 'LEAD';
