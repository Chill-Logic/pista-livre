-- Pedido de manutenção: alguém viu que o veículo precisa de um serviço; fecha
-- quando vira manutenção, débito do cliente, ou é dispensado.
-- CreateEnum
CREATE TYPE "MaintenanceRequestOrigin" AS ENUM ('CUSTOMER', 'STAFF', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "MaintenanceRequestStatus" AS ENUM ('OPEN', 'DONE', 'DISMISSED');

-- CreateTable
CREATE TABLE "maintenance_requests" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "rentalId" TEXT,
    "customerId" TEXT,
    "origin" "MaintenanceRequestOrigin" NOT NULL,
    "description" TEXT NOT NULL,
    "services" TEXT[],
    "mileage" INTEGER NOT NULL,
    "status" "MaintenanceRequestStatus" NOT NULL DEFAULT 'OPEN',
    "requestedByUserId" TEXT,
    "requestedByCustomerId" TEXT,
    "maintenanceId" TEXT,
    "customerDebtId" TEXT,
    "resolutionNote" TEXT,
    "resolvedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "maintenance_requests_vehicleId_idx" ON "maintenance_requests"("vehicleId");

-- CreateIndex
CREATE INDEX "maintenance_requests_rentalId_idx" ON "maintenance_requests"("rentalId");

-- CreateIndex
CREATE INDEX "maintenance_requests_customerId_idx" ON "maintenance_requests"("customerId");

-- CreateIndex
CREATE INDEX "maintenance_requests_status_idx" ON "maintenance_requests"("status");

-- CreateIndex
CREATE INDEX "maintenance_requests_companyId_idx" ON "maintenance_requests"("companyId");

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "rentals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_maintenanceId_fkey" FOREIGN KEY ("maintenanceId") REFERENCES "maintenances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_customerDebtId_fkey" FOREIGN KEY ("customerDebtId") REFERENCES "customer_debts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

