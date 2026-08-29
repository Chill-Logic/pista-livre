-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "cnhIssuedAt" TIMESTAMP(3),
ADD COLUMN     "cnhValidUntil" TIMESTAMP(3),
ADD COLUMN     "maritalStatus" TEXT,
ADD COLUMN     "nationality" TEXT,
ADD COLUMN     "profession" TEXT,
ADD COLUMN     "rg" TEXT,
ADD COLUMN     "zip" TEXT;

