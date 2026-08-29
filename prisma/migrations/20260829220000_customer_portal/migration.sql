-- AlterTable
ALTER TABLE "customers" ADD COLUMN "passwordHash" TEXT;
ALTER TABLE "customers" ADD COLUMN "lastLoginAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "documents" ADD COLUMN "uploadedByCustomerId" TEXT;
