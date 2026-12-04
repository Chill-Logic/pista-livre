-- Condutores adicionais da locação (devedores solidários), 04/12/2026.
ALTER TABLE "rentals" ADD COLUMN "additionalDrivers" JSONB NOT NULL DEFAULT '[]';
