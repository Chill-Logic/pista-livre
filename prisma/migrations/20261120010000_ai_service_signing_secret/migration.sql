-- App de serviço passa a ASSINAR os pedidos (HMAC): o backend guarda o segredo
-- cifrado (precisa dele para conferir) no lugar do hash do token. Os tokens
-- antigos deixam de valer: reconecte o app (Integrações › WhatsApp › Conectar).
DROP INDEX IF EXISTS "oauth_clients_secretHash_key";
ALTER TABLE "oauth_clients" DROP COLUMN IF EXISTS "secretHash";
ALTER TABLE "oauth_clients" ADD COLUMN "secretCipher" TEXT;
