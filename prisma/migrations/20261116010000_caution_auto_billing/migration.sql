-- Caução: cobrar as próximas parcelas automaticamente (opt-in por locação).
ALTER TABLE "rentals" ADD COLUMN "cautionAutoBilling" BOOLEAN NOT NULL DEFAULT false;
