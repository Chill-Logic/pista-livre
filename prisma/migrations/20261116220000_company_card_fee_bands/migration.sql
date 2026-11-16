-- Juros do cartão no link de pagamento, editáveis em Configurações (null = padrão).
ALTER TABLE "companies" ADD COLUMN "cardFeeBands" JSONB;
