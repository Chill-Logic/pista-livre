-- Papel: cada ferramenta ligada ou desligada explicitamente; sem linha = padrão da ferramenta.
ALTER TABLE "ai_role_grants" ADD COLUMN "granted" BOOLEAN NOT NULL DEFAULT true;

-- Papéis já configurados (marcador tool = ''): o que não estava marcado entre as
-- 13 ferramentas que existiam vira "desligada" explícita, para nada mudar.
INSERT INTO "ai_role_grants" ("id", "role", "tool", "granted", "createdAt")
SELECT 'arg_' || md5(r."role" || ':' || t."tool"), r."role", t."tool", false, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "role" FROM "ai_role_grants" WHERE "tool" = '') r
CROSS JOIN (VALUES
  ('buscar_locacoes'), ('ver_locacao'), ('buscar_clientes'), ('ver_cliente'), ('buscar_veiculos'),
  ('listar_planos'), ('listar_modelos_de_contrato'), ('ver_lead'), ('ler_documento'),
  ('substituir_trecho'), ('inserir_trecho'), ('remover_trecho'), ('reescrever_documento')
) AS t("tool")
WHERE NOT EXISTS (
  SELECT 1 FROM "ai_role_grants" g WHERE g."role" = r."role" AND g."tool" = t."tool"
);

-- O marcador de "papel configurado" não é mais preciso.
DELETE FROM "ai_role_grants" WHERE "tool" = '';

-- Ações de escrita propostas pela IA, à espera de confirmação.
CREATE TABLE "ai_pending_actions" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT,
    "grantId" TEXT,
    "tokenHash" TEXT,
    "input" JSONB NOT NULL,
    "payload" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "result" JSONB,
    "error" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_pending_actions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ai_pending_actions_tokenHash_key" ON "ai_pending_actions"("tokenHash");
CREATE INDEX "ai_pending_actions_userId_status_idx" ON "ai_pending_actions"("userId", "status");
