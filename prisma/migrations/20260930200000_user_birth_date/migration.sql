-- Data de nascimento do usuário (staff). Opcional: registros antigos não têm.
-- Alimenta o banner de aniversariantes do painel, junto com o do cliente.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "birthDate" TIMESTAMP(3);
