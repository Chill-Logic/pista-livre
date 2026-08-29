-- AlterTable
ALTER TABLE "customers" ADD COLUMN "addressNumber" TEXT;
ALTER TABLE "customers" RENAME COLUMN "cnhIssuedAt" TO "driverLicenseIssuedAt";
ALTER TABLE "customers" RENAME COLUMN "cnhValidUntil" TO "driverLicenseValidUntil";
