-- Aluguel na diária não tem multa/juros (regra da casa: o valor da diária já
-- embute o atraso). Zera nas cobranças de aluguel de diária ainda em aberto,
-- que nasceram com o default de 10%/1%. As pagas ficam como estão (histórico).
-- Só as fora do Asaas: as do gateway têm a multa registrada lá, e zerar aqui
-- faria a tela discordar da fatura.
UPDATE "payments" p
SET "finePercent" = 0, "interestPercent" = 0
FROM "rentals" r
WHERE p."rentalId" = r."id"
  AND r."ratePeriod" = 'DAILY'
  AND p."purpose" = 'RENT'
  AND p."provider" = 'manual'
  AND p."status" IN ('PENDING', 'OVERDUE');
