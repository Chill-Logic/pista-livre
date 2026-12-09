-- Fotos/PDFs do atendimento do WhatsApp (dono = o atendimento). Migration própria:
-- o valor novo de enum não pode ser usado na mesma transação.
ALTER TYPE "DocumentOwnerType" ADD VALUE 'SUPPORT_TICKET';
