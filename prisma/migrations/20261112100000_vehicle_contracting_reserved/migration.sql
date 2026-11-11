-- Veículo numa locação antes da assinatura: "Em contratação" (nada pago) ou "Reservado" (algo pago).
ALTER TYPE "VehicleStatus" ADD VALUE 'IN_CONTRACTING';
ALTER TYPE "VehicleStatus" ADD VALUE 'RESERVED';
