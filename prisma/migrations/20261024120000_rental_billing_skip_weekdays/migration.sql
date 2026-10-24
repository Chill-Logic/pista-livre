-- Dias da semana sem cobrança na locação DIÁRIA (0=Dom..6=Sáb): a automação
-- de aluguel pula esses dias.
ALTER TABLE "rentals" ADD COLUMN "billingSkipWeekdays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];

-- Regra da casa: domingo não conta na diária. As diárias que já existem
-- passam a pular o domingo (editável por locação).
UPDATE "rentals" SET "billingSkipWeekdays" = ARRAY[0] WHERE "ratePeriod" = 'DAILY';
