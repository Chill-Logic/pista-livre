-- Contrato de administração com REPASSE FIXO por veículo (pro rata dos dias
-- alugados, menos a taxa de manutenção em % e as despesas do proprietário).
-- Aditiva: os contratos existentes seguem no modo SHARE (taxa da empresa).
ALTER TABLE "partner_contracts" ADD COLUMN "payoutMode" TEXT NOT NULL DEFAULT 'SHARE';
ALTER TABLE "partner_contracts" ADD COLUMN "fixedPayout" DECIMAL(10,2);
ALTER TABLE "partner_contracts" ADD COLUMN "maintenanceFeePercent" DECIMAL(5,2);
