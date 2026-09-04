-- Data de nascimento do cliente (opcional; usada como idade na ficha e
-- coletada junto com os demais dados do contrato).
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "birthDate" TIMESTAMP(3);
