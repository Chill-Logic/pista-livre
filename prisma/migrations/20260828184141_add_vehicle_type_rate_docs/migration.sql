-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('CAR', 'MOTORCYCLE', 'TRUCK', 'VAN', 'BUS');
-- CreateEnum
CREATE TYPE "RatePeriod" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY');
-- AlterTable
ALTER TABLE "vehicles" DROP COLUMN "dailyRate",
ADD COLUMN     "chassis" TEXT NOT NULL,
ADD COLUMN     "rate" DECIMAL(10,2) NOT NULL,
ADD COLUMN     "ratePeriod" "RatePeriod" NOT NULL DEFAULT 'DAILY',
ADD COLUMN     "renavam" TEXT NOT NULL,
ADD COLUMN     "type" "VehicleType" NOT NULL;
-- CreateIndex
CREATE UNIQUE INDEX "vehicles_chassis_key" ON "vehicles"("chassis");
-- CreateIndex
CREATE UNIQUE INDEX "vehicles_renavam_key" ON "vehicles"("renavam");
-- CreateIndex
CREATE INDEX "vehicles_type_idx" ON "vehicles"("type");
