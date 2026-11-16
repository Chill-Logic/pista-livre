-- Antecipação embutida nos juros do cartão do link de pagamento (null = não embute).
ALTER TABLE "companies" ADD COLUMN "cardAnticipation" JSONB;
