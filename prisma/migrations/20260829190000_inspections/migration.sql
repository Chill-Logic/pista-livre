-- CreateEnum
CREATE TYPE "InspectionType" AS ENUM ('FULL', 'KM');

-- CreateEnum
CREATE TYPE "InspectionActor" AS ENUM ('LESSOR', 'LESSEE');

-- CreateEnum
CREATE TYPE "InspectionItemKind" AS ENUM ('PHOTO', 'READING', 'CHECK');

-- AlterEnum
ALTER TYPE "DocumentOwnerType" ADD VALUE 'INSPECTION';

-- CreateTable
CREATE TABLE "inspection_requirements" (
    "id" TEXT NOT NULL,
    "vehicleTypeId" TEXT NOT NULL,
    "kind" "InspectionItemKind" NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inspection_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspections" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "rentalId" TEXT,
    "type" "InspectionType" NOT NULL DEFAULT 'FULL',
    "performedBy" "InspectionActor" NOT NULL DEFAULT 'LESSOR',
    "performedByUserId" TEXT,
    "performedByCustomerId" TEXT,
    "mileage" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_items" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "kind" "InspectionItemKind" NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "numericValue" INTEGER,
    "textValue" TEXT,
    "boolValue" BOOLEAN,
    "documentId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "inspection_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_policy" (
    "id" TEXT NOT NULL,
    "fullEveryDays" INTEGER NOT NULL DEFAULT 15,
    "kmEveryDays" INTEGER NOT NULL DEFAULT 7,
    "kmEveryKm" INTEGER NOT NULL DEFAULT 1000,
    "kmOnMaintenance" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspection_policy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inspection_requirements_vehicleTypeId_idx" ON "inspection_requirements"("vehicleTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_requirements_vehicleTypeId_key_key" ON "inspection_requirements"("vehicleTypeId", "key");

-- CreateIndex
CREATE INDEX "inspections_vehicleId_idx" ON "inspections"("vehicleId");

-- CreateIndex
CREATE INDEX "inspections_rentalId_idx" ON "inspections"("rentalId");

-- CreateIndex
CREATE INDEX "inspection_items_inspectionId_idx" ON "inspection_items"("inspectionId");

-- AddForeignKey
ALTER TABLE "inspection_requirements" ADD CONSTRAINT "inspection_requirements_vehicleTypeId_fkey" FOREIGN KEY ("vehicleTypeId") REFERENCES "vehicle_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "rentals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_items" ADD CONSTRAINT "inspection_items_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

