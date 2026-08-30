-- Link a reimbursement to the wallet method used + snapshot the validated owner.
ALTER TABLE "reimbursement_requests" ADD COLUMN "walletMethodId" TEXT;
ALTER TABLE "reimbursement_requests" ADD COLUMN "pixOwnerName" TEXT;
