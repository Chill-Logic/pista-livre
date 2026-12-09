-- Atendimento do cliente no WhatsApp: protocolo, mensagens e eventos (SLA).
CREATE TABLE "support_tickets" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "protocol" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'whatsapp',
    "clientId" TEXT,
    "chatId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "contactName" TEXT,
    "customerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'BOT',
    "openedBy" TEXT NOT NULL DEFAULT 'CUSTOMER',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firstBotReplyAt" TIMESTAMP(3),
    "escalatedAt" TIMESTAMP(3),
    "escalationReason" TEXT,
    "assignedUserId" TEXT,
    "assignedAt" TIMESTAMP(3),
    "firstStaffReplyAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedByUserId" TEXT,
    "closeReason" TEXT,
    "closeNote" TEXT,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastCustomerMessageAt" TIMESTAMP(3),
    "customerMessages" INTEGER NOT NULL DEFAULT 0,
    "botMessages" INTEGER NOT NULL DEFAULT 0,
    "staffMessages" INTEGER NOT NULL DEFAULT 0,
    "topics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pendingAction" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "support_tickets_protocol_key" ON "support_tickets"("protocol");
CREATE INDEX "support_tickets_chatId_status_idx" ON "support_tickets"("chatId", "status");
CREATE INDEX "support_tickets_status_lastMessageAt_idx" ON "support_tickets"("status", "lastMessageAt");
CREATE INDEX "support_tickets_customerId_idx" ON "support_tickets"("customerId");
CREATE INDEX "support_tickets_openedAt_idx" ON "support_tickets"("openedAt");

CREATE TABLE "support_messages" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "userId" TEXT,
    "text" TEXT NOT NULL,
    "externalId" TEXT,
    "attachmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "delivery" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "support_messages_ticketId_createdAt_idx" ON "support_messages"("ticketId", "createdAt");
CREATE INDEX "support_messages_externalId_idx" ON "support_messages"("externalId");
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_ticketId_fkey"
  FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "support_ticket_events" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "userId" TEXT,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "support_ticket_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "support_ticket_events_ticketId_createdAt_idx" ON "support_ticket_events"("ticketId", "createdAt");
ALTER TABLE "support_ticket_events" ADD CONSTRAINT "support_ticket_events_ticketId_fkey"
  FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Pedido do dono (09/12/2026): "solicitou atendimento" e "assumiu" vão para o grupo
-- de avisos que já estiver configurado.
UPDATE "notification_config"
SET "whatsappTypes" = ARRAY(SELECT DISTINCT unnest("whatsappTypes" || ARRAY['support.requested', 'support.assumed']::TEXT[]))
WHERE "whatsappGroupId" IS NOT NULL;
