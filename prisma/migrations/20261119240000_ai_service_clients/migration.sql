-- App de serviço (bot do WhatsApp): usa o chat da IA em nome de quem escreveu,
-- identificado pelo telefone. Token próprio, guardado só como hash.
ALTER TABLE "oauth_clients" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'oauth';
ALTER TABLE "oauth_clients" ADD COLUMN "secretHash" TEXT;
CREATE UNIQUE INDEX "oauth_clients_secretHash_key" ON "oauth_clients"("secretHash");
