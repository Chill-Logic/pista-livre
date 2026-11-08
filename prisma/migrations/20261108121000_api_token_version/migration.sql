-- Versão do Bearer do SPA: trocar a senha incrementa, e todo token assinado
-- com a versão anterior deixa de valer (revogação sem lista negra).
ALTER TABLE "users" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "customers" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
