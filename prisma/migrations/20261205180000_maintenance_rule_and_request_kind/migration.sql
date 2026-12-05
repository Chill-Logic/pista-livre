-- Regra de manutenção da locação + tipo do pedido de manutenção, 05/12/2026.
CREATE TYPE "MaintenanceRule" AS ENUM ('COMPANY', 'CUSTOMER_OIL');
CREATE TYPE "MaintenanceRequestKind" AS ENUM ('PREVENTIVE', 'CORRECTIVE');
ALTER TABLE "rentals" ADD COLUMN "maintenanceRule" "MaintenanceRule" NOT NULL DEFAULT 'COMPANY';
ALTER TABLE "maintenance_requests" ADD COLUMN "kind" "MaintenanceRequestKind";
