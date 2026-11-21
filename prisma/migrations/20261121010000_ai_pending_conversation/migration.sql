-- WhatsApp: em que conversa (grupo) a ação foi pedida. No grupo, outra pessoa da
-- equipe (mesmo nível ou acima, com a ferramenta liberada) pode aprovar ou recusar
-- no lugar de quem pediu — só naquela conversa.
ALTER TABLE "ai_pending_actions" ADD COLUMN "conversationKey" TEXT;
CREATE INDEX "ai_pending_actions_conversationKey_status_idx" ON "ai_pending_actions"("conversationKey", "status");
