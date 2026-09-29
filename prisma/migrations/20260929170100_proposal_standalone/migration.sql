-- Proposta avulsa: o lead deixa de ser obrigatório e o destinatário passa a
-- ficar congelado na própria proposta (nome/telefone/e-mail digitados na hora).
-- Aditivo: nada muda para as propostas que já nasceram de um lead.
ALTER TABLE "proposals" ALTER COLUMN "leadId" DROP NOT NULL;

ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "recipientName" TEXT;
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "recipientPhone" TEXT;
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "recipientEmail" TEXT;

-- Propostas antigas guardam o nome do lead só no snapshot de variáveis; copia
-- para a coluna, que vira a fonte única de exibição nas listas.
UPDATE "proposals" p
SET "recipientName" = l."name", "recipientPhone" = l."phone", "recipientEmail" = l."email"
FROM "leads" l
WHERE p."leadId" = l."id" AND p."recipientName" IS NULL;
