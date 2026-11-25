-- Outros telefones do mesmo usuário (ex.: o celular da empresa): o Livrinho no
-- WhatsApp atende por eles como a própria pessoa.
ALTER TABLE "users" ADD COLUMN "extraPhones" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
