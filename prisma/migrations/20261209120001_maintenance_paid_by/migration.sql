-- Who paid a maintenance becomes a stored fact (it used to be guessed from who
-- registered it). The backfill reproduces the rule the analysis and the partner
-- payout used (payerOf), so no historical number moves:
--   * registered by the customer (portal/WhatsApp) -> CUSTOMER_REIMBURSABLE
--     (payerOf then folded in the reimbursement state, as maintenancePayer does);
--   * ... on a CUSTOMER_OIL rental and with no reimbursement request -> CUSTOMER
--     (the customer pays the oil, nothing to reimburse — same derived payer,
--     "Cliente, sem reembolso");
--   * registered by the staff but linked to a PAID reimbursement (created on
--     approving it) -> CUSTOMER_REIMBURSABLE: payerOf said COMPANY, now it is
--     "Cliente, reembolsado"; both count as company-paid in the payout, so the
--     payout does not change. Staff-registered ones with a reimbursement still
--     PENDING/APPROVED stay COMPANY (moving them would hide their cost from the
--     payout until paid).
--   * everything else -> COMPANY (the default).
-- Idempotent: only touches rows still at the default.

-- CreateEnum
CREATE TYPE "MaintenancePaidBy" AS ENUM ('COMPANY', 'CUSTOMER', 'CUSTOMER_REIMBURSABLE');

-- AlterTable
ALTER TABLE "maintenances" ADD COLUMN "paidBy" "MaintenancePaidBy" NOT NULL DEFAULT 'COMPANY';

-- Backfill
UPDATE "maintenances" m
SET "paidBy" = 'CUSTOMER'
WHERE m."paidBy" = 'COMPANY'
  AND m."performedByCustomerId" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "rentals" r WHERE r."id" = m."rentalId" AND r."maintenanceRule" = 'CUSTOMER_OIL')
  AND NOT EXISTS (SELECT 1 FROM "reimbursement_requests" rr WHERE rr."maintenanceId" = m."id");

UPDATE "maintenances" m
SET "paidBy" = 'CUSTOMER_REIMBURSABLE'
WHERE m."paidBy" = 'COMPANY'
  AND (
    m."performedByCustomerId" IS NOT NULL
    OR EXISTS (SELECT 1 FROM "reimbursement_requests" rr WHERE rr."maintenanceId" = m."id" AND rr."status" = 'PAID')
  );
