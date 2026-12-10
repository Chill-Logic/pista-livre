-- Payment.customerId passa a ser a única fonte do dono da cobrança (o código
-- deixa de recuar para a locação). Preenche as antigas a partir da locação.
-- Idempotente: só toca linhas ainda NULL. Cobrança sem locação e sem cliente
-- (não deveria existir) fica como está — ver a consulta de checagem no
-- relatório da entrega.
UPDATE "payments" p
SET "customerId" = r."customerId"
FROM "rentals" r
WHERE p."rentalId" = r."id"
  AND p."customerId" IS NULL;
