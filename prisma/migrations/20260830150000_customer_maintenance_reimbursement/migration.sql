-- Maintenance registered by a portal customer (enables "pedir reembolso").
ALTER TABLE "maintenances" ADD COLUMN "performedByCustomerId" TEXT;

-- Reimbursement originated from a maintenance (locked amount = its cost).
ALTER TABLE "reimbursement_requests" ADD COLUMN "maintenanceId" TEXT;

-- CreateIndex
CREATE INDEX "reimbursement_requests_maintenanceId_idx" ON "reimbursement_requests"("maintenanceId");

-- AddForeignKey
ALTER TABLE "reimbursement_requests" ADD CONSTRAINT "reimbursement_requests_maintenanceId_fkey" FOREIGN KEY ("maintenanceId") REFERENCES "maintenances"("id") ON DELETE SET NULL ON UPDATE CASCADE;
