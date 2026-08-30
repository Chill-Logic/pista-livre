-- Enum: novo valor em migration própria e NÃO usado aqui (PG não deixa usar o
-- valor novo na mesma transação). O seed-config passa a criar categorias COMPANY.
ALTER TYPE "DocumentOwnerType" ADD VALUE IF NOT EXISTS 'COMPANY';
