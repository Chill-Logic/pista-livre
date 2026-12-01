-- Km do painel no pedido de reembolso (pedidos antigos ficam null).
ALTER TABLE "reimbursement_requests" ADD COLUMN "mileage" INTEGER;
