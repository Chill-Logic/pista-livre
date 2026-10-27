-- Complemento de 20261027120000: as diárias fora do Asaas JÁ PAGAS também
-- nasceram com o default de 10%/1%. Zera para que o que veio a mais nelas leia
-- como adiantamento, não multa. Só a cobrança no valor da diária atual — numa
-- locação que já foi semanal, as cobranças semanais antigas mantêm a multa.
UPDATE "payments" p
SET "finePercent" = 0, "interestPercent" = 0
FROM "rentals" r
WHERE p."rentalId" = r."id"
  AND r."ratePeriod" = 'DAILY'
  AND p."purpose" = 'RENT'
  AND p."provider" = 'manual'
  AND p."amount" = r."rate"
  AND p."status" IN ('RECEIVED', 'CONFIRMED');
