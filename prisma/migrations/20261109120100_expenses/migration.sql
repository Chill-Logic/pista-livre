-- Conta do mês: o custo fixo ganha como é cobrado, vencimento e vigência, e
-- nasce o lançamento de despesa (mês de custo fixo ou gasto avulso). Aditiva.

-- CreateEnum
CREATE TYPE "SupplierBilling" AS ENUM ('SINGLE', 'PER_VEHICLE');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('OPEN', 'PAID', 'WAIVED');

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "billing" "SupplierBilling" NOT NULL DEFAULT 'SINGLE',
ADD COLUMN     "dueDay" INTEGER,
ADD COLUMN     "endsOn" TIMESTAMP(3),
ADD COLUMN     "startsOn" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "expenses" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "supplierId" TEXT,
    "vehicleId" TEXT,
    "competence" TIMESTAMP(3) NOT NULL,
    "description" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'OPEN',
    "paidAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expenses_companyId_idx" ON "expenses"("companyId");

-- CreateIndex
CREATE INDEX "expenses_supplierId_idx" ON "expenses"("supplierId");

-- CreateIndex
CREATE INDEX "expenses_competence_idx" ON "expenses"("competence");

-- Um lançamento por mês de cada custo (e por veículo, quando a conta é por
-- veículo). Dois índices parciais porque o UNIQUE comum trata NULL como
-- diferente de NULL — e o veículo é NULL na conta única. Fora do Prisma (ele
-- não descreve índice parcial); o serviço checa antes e o índice garante.
CREATE UNIQUE INDEX "expenses_supplier_month_key" ON "expenses"("supplierId", "competence")
    WHERE "supplierId" IS NOT NULL AND "vehicleId" IS NULL;
CREATE UNIQUE INDEX "expenses_supplier_vehicle_month_key" ON "expenses"("supplierId", "vehicleId", "competence")
    WHERE "supplierId" IS NOT NULL AND "vehicleId" IS NOT NULL;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
