-- De quando a conciliação da diária conta (data de calendário). Null = a
-- partir da 1ª cobrança de aluguel.
ALTER TABLE "rentals" ADD COLUMN "rentReconcileFrom" TIMESTAMP(3);
