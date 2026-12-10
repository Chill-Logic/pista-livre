-- "Envio concluído": the team's notice about a reimbursement / maintenance
-- request goes out only once the files are stored (the client's submit, or
-- the job after a few minutes) instead of a setTimeout lost on restart.
ALTER TABLE "reimbursement_requests" ADD COLUMN IF NOT EXISTS "submittedAt" TIMESTAMP(3);
ALTER TABLE "maintenance_requests" ADD COLUMN IF NOT EXISTS "submittedAt" TIMESTAMP(3);

-- Existing requests were already told (or their notice is long gone): marked
-- as sent so the job never announces them again. Idempotent.
UPDATE "reimbursement_requests" SET "submittedAt" = "createdAt" WHERE "submittedAt" IS NULL;
UPDATE "maintenance_requests" SET "submittedAt" = "createdAt" WHERE "submittedAt" IS NULL;
