-- Ciclo de vida do cliente: PROSPECT (cadastro feito, contrato não assinado) vs
-- ACTIVE (assinou). Separa "existe cadastro" de "é cliente" — antes disso, criar
-- o Customer era o que marcava o lead como ganho, o que acontecia ANTES da
-- assinatura.
CREATE TYPE "CustomerStatus" AS ENUM ('PROSPECT', 'ACTIVE');

-- Backfill conservador: quem JÁ está na base é cliente, ponto. Rotular a base
-- atual por heurística (tem locação? tem contrato?) mentiria sobre gente real.
ALTER TABLE "customers" ADD COLUMN "status" "CustomerStatus" NOT NULL DEFAULT 'ACTIVE';

-- Daqui pra frente, cadastro novo nasce PROSPECT e vira ACTIVE na assinatura.
ALTER TABLE "customers" ALTER COLUMN "status" SET DEFAULT 'PROSPECT';
