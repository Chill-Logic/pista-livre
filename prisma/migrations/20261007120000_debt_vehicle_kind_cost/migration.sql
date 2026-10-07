-- Dívida ganha ATRIBUIÇÃO, NATUREZA e DECISÃO DE CUSTO — três coisas separadas
-- de propósito:
--   vehicleId    = de quem é a dívida (null = da empresa). Preenchido NÃO quer
--                  dizer financiamento: pode ser o empréstimo que pagou o
--                  conserto daquela moto.
--   kind         = que natureza tem (rótulo na tela e no relatório).
--   countsAsCost = se a parcela entra no custo mensal da projeção.
-- Aditivo: o default mantém toda dívida já registrada como empréstimo da
-- empresa, fora da conta de custos (nada entra na projeção por omissão).
CREATE TYPE "DebtKind" AS ENUM ('LOAN', 'FINANCING', 'OTHER');

ALTER TABLE "debts" ADD COLUMN "kind" "DebtKind" NOT NULL DEFAULT 'LOAN';
ALTER TABLE "debts" ADD COLUMN "vehicleId" TEXT;
ALTER TABLE "debts" ADD COLUMN "countsAsCost" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "debts_vehicleId_idx" ON "debts"("vehicleId");

-- O veículo pode ser excluído; a dívida continua (o dinheiro foi pego de
-- verdade), só perde a atribuição.
ALTER TABLE "debts" ADD CONSTRAINT "debts_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
