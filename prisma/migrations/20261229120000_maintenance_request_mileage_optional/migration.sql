-- O km do painel deixou de ser obrigatório no pedido de manutenção (29/12/2026).
ALTER TABLE "maintenance_requests" ALTER COLUMN "mileage" DROP NOT NULL;
