-- Dias específicos abonados na diária ([{ "date": "yyyy-mm-dd", "reason": ... }]):
-- não são cobrados pela automação nem contam no saldo da diária.
ALTER TABLE "rentals" ADD COLUMN "billingWaivedDays" JSONB NOT NULL DEFAULT '[]';
