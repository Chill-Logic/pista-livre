-- Multa/juros deixam de ser inventados na leitura (NULL era lido como o padrão
-- da casa, 2% / 1% ao mês). Para não mudar o que a tela mostra hoje:
-- - cobranças MANUAIS (fora do Asaas) sem percentual ganham o padrão que a
--   leitura já aplicava (2% / 1%);
-- - cobranças do ASAAS sem percentual (importadas pelo "Sincronizar do Asaas"
--   ou anteriores a 30/08/2026) ficam NULL: o próximo sincronizar grava os
--   percentuais que o Asaas tem de fato. Até lá, lidas sem multa/juros.
-- Idempotente: só toca linhas ainda NULL.
UPDATE "payments"
SET "finePercent" = COALESCE("finePercent", 2),
    "interestPercent" = COALESCE("interestPercent", 1)
WHERE "provider" = 'manual'
  AND ("finePercent" IS NULL OR "interestPercent" IS NULL);
