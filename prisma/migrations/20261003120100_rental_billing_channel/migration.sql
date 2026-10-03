-- Canal de cobrança da locação: por onde a automação de aluguel emite.
-- ASAAS (default, comportamento atual) gera a cobrança no gateway; MANUAL gera
-- só no nosso banco — o cliente paga direto no nosso pix e o staff dá a baixa.
CREATE TYPE "BillingChannel" AS ENUM ('ASAAS', 'MANUAL');

ALTER TABLE "rentals"
  ADD COLUMN "billingChannel" "BillingChannel" NOT NULL DEFAULT 'ASAAS';
