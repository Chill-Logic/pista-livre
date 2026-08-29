-- CreateEnum
CREATE TYPE "SupplierScope" AS ENUM ('COMPANY', 'VEHICLE');

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" "SupplierScope" NOT NULL DEFAULT 'VEHICLE',
    "monthlyAmount" DECIMAL(10,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_suppliers" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "monthlyAmount" DECIMAL(10,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financings" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "label" TEXT,
    "monthlyAmount" DECIMAL(10,2) NOT NULL,
    "remainingInstallments" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "financings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vehicle_suppliers_vehicleId_idx" ON "vehicle_suppliers"("vehicleId");
CREATE INDEX "vehicle_suppliers_supplierId_idx" ON "vehicle_suppliers"("supplierId");
CREATE UNIQUE INDEX "vehicle_suppliers_supplierId_vehicleId_key" ON "vehicle_suppliers"("supplierId", "vehicleId");
CREATE INDEX "financings_vehicleId_idx" ON "financings"("vehicleId");

-- AddForeignKey
ALTER TABLE "vehicle_suppliers" ADD CONSTRAINT "vehicle_suppliers_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_suppliers" ADD CONSTRAINT "vehicle_suppliers_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "financings" ADD CONSTRAINT "financings_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
