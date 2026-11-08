-- Reembolso pago POR FORA (o sistema não faz saída de dinheiro): o staff
-- registra quando e quanto pagou, com uma observação opcional.
ALTER TABLE "reimbursement_requests" ADD COLUMN "paidAt" TIMESTAMP(3);
ALTER TABLE "reimbursement_requests" ADD COLUMN "paidAmount" DECIMAL(10,2);
ALTER TABLE "reimbursement_requests" ADD COLUMN "paidNote" TEXT;
