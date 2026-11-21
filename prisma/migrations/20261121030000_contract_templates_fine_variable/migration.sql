-- Multa e juros dos modelos de contrato passam a vir da regra da casa (2% e 1%
-- desde 21/11/2026), pelas variáveis {{rental.finePercent}} e
-- {{rental.interestPercent}}, em vez do número escrito no texto. Assim o
-- contrato novo nunca discorda da cobrança. Contratos já gerados não mudam
-- (guardam o texto renderizado).
UPDATE "contract_templates"
SET "bodyHtml" = regexp_replace(
      regexp_replace("bodyHtml", 'multa(\s+)de(\s+)\d+(,\d+)?\s*%', 'multa\1de\2{{rental.finePercent}}', 'gi'),
      'juros(\s+)de(\s+)\d+(,\d+)?\s*%(\s+)ao(\s+)m', 'juros\1de\2{{rental.interestPercent}}\4ao\5m', 'gi'),
    "updatedAt" = NOW()
WHERE "bodyHtml" ~* 'multa\s+de\s+\d+(,\d+)?\s*%';
