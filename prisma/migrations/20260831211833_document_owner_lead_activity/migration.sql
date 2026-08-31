-- Anexos por atividade de lead. Migration própria (ADD VALUE de enum).
ALTER TYPE "DocumentOwnerType" ADD VALUE IF NOT EXISTS 'LEAD_ACTIVITY';
