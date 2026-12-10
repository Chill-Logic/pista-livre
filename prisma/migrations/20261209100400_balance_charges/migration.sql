-- As cobranças PIX dos links de SALDO DEVEDOR já emitidas viram BALANCE
-- (identificadas pelo próprio link: payment_links.kind = 'BALANCE' aponta para
-- elas em pixPaymentId). Idempotente.
UPDATE "payments" p
SET "purpose" = 'BALANCE'
FROM "payment_links" l
WHERE l."kind" = 'BALANCE'
  AND l."pixPaymentId" = p."id"
  AND p."purpose" = 'RENT';
