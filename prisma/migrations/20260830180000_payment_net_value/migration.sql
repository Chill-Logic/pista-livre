-- Net value actually credited by Asaas (paidValue minus transaction/notification
-- fees). paidValue - netValue = what Asaas retained.
ALTER TABLE "payments" ADD COLUMN "netValue" DECIMAL(10,2);
