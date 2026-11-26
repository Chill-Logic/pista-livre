-- Débito do cliente pode apontar a manutenção ou a despesa que ele ressarce.
ALTER TABLE "customer_debts" ADD COLUMN "maintenanceId" TEXT;
ALTER TABLE "customer_debts" ADD COLUMN "expenseId" TEXT;

CREATE INDEX "customer_debts_maintenanceId_idx" ON "customer_debts"("maintenanceId");
CREATE INDEX "customer_debts_expenseId_idx" ON "customer_debts"("expenseId");

ALTER TABLE "customer_debts" ADD CONSTRAINT "customer_debts_maintenanceId_fkey" FOREIGN KEY ("maintenanceId") REFERENCES "maintenances"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "customer_debts" ADD CONSTRAINT "customer_debts_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
