-- Linha do tempo de valores da locação: cada dia usa o valor vigente nele, e
-- mudar a diária não reescreve o passado. Toda locação existente ganha um
-- trecho só, desde o início, com o valor de hoje — nada muda nas contas.
ALTER TABLE "rentals" ADD COLUMN "rateSegments" JSONB NOT NULL DEFAULT '[]';

UPDATE "rentals"
SET "rateSegments" = jsonb_build_array(
  jsonb_build_object(
    'from', to_char("startDate", 'YYYY-MM-DD'),
    'rate', "rate",
    'debtSharePerWeek', 0
  )
);
