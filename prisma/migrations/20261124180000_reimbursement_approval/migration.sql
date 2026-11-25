-- Reembolso: aprovar (sem mover dinheiro) com vínculo obrigatório — a
-- manutenção (maintenanceId, que já existia) ou o motivo de não ser manutenção.
ALTER TABLE "reimbursement_requests" ADD COLUMN "approvedAt" TIMESTAMP(3);
ALTER TABLE "reimbursement_requests" ADD COLUMN "approvedByUserId" TEXT;
ALTER TABLE "reimbursement_requests" ADD COLUMN "notMaintenanceReason" TEXT;
