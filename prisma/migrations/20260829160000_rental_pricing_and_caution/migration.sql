-- CreateEnum
CREATE TYPE "CautionType" AS ENUM ('FIXED', 'WEEKLY', 'INSTALLMENTS');

-- CreateEnum
CREATE TYPE "RentalSource" AS ENUM ('SYSTEM', 'MANUAL');

-- AlterTable
ALTER TABLE "rentals" DROP COLUMN "dailyRate",
DROP COLUMN "totalAmount",
ADD COLUMN     "cautionInstallments" JSONB,
ADD COLUMN     "cautionTotal" DECIMAL(10,2),
ADD COLUMN     "cautionType" "CautionType",
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "paymentMethod" "PaymentMethod",
ADD COLUMN     "paymentWeekday" INTEGER,
ADD COLUMN     "rate" DECIMAL(10,2) NOT NULL,
ADD COLUMN     "ratePeriod" "RatePeriod" NOT NULL DEFAULT 'WEEKLY',
ADD COLUMN     "source" "RentalSource" NOT NULL DEFAULT 'SYSTEM',
ALTER COLUMN "endDate" DROP NOT NULL;

