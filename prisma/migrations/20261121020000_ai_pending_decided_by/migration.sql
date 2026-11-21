-- Quem decidiu (aprovou ou recusou) a ação: no grupo do WhatsApp pode ser outra
-- pessoa, não quem pediu. Vai no contexto do Livrinho como fato do sistema.
ALTER TABLE "ai_pending_actions" ADD COLUMN "decidedByUserId" TEXT;
