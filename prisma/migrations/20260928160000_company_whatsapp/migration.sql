-- WhatsApp de atendimento da empresa: destino do briefing que o cliente envia
-- ao concluir o questionário. Aditivo e nullable (sem número = sem link).
ALTER TABLE "companies" ADD COLUMN "whatsapp" TEXT;
