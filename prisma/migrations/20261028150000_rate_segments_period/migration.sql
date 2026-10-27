-- Trecho da linha do tempo passa a carregar a PERIODICIDADE e a unidade da
-- parte de débito (o operador digita "450 por semana", "1.800 por mês").
-- Converte o formato anterior ({from, rate, debtSharePerWeek}) sem mudar conta:
-- periodicidade = a atual da locação; débito = o mesmo valor, por semana.
UPDATE "rentals" r
SET "rateSegments" = (
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'from', seg->>'from',
      'rate', (seg->>'rate')::numeric,
      'ratePeriod', COALESCE(seg->>'ratePeriod', r."ratePeriod"::text),
      'debtShare', COALESCE((seg->>'debtShare')::numeric, (seg->>'debtSharePerWeek')::numeric, 0),
      'debtSharePeriod', COALESCE(seg->>'debtSharePeriod', 'WEEKLY')
    )
    ORDER BY seg->>'from'
  ), '[]'::jsonb)
  FROM jsonb_array_elements(r."rateSegments") AS seg
)
WHERE jsonb_array_length(r."rateSegments") > 0;
