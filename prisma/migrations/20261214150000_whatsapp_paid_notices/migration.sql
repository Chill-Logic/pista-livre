-- Aviso no WhatsApp: quando o cliente (reembolso) e o parceiro (repasse) foram avisados.
ALTER TABLE "reimbursement_requests" ADD COLUMN "notifiedAt" TIMESTAMP(3);
ALTER TABLE "partner_payout_payments" ADD COLUMN "notifiedAt" TIMESTAMP(3);
