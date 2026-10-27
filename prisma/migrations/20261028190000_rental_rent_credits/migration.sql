-- Descontos em dinheiro no aluguel ([{ id, date, amount, reason, showInReport }]):
-- ex.: manutenção paga pelo locatário abatida da semana. Contam como pagamento
-- na conciliação e no extrato do cliente, em qualquer periodicidade.
ALTER TABLE "rentals" ADD COLUMN "rentCredits" JSONB NOT NULL DEFAULT '[]';
