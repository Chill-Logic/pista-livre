-- CreateEnum
CREATE TYPE "RentBillingTiming" AS ENUM ('CYCLE_START', 'CYCLE_END');

-- AlterTable: rent auto-billing opt-in + prepaid/postpaid timing
ALTER TABLE "rentals" ADD COLUMN     "autoBillingEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rentBillingTiming" "RentBillingTiming" NOT NULL DEFAULT 'CYCLE_START';
