-- Pix recebidos fora do gateway por locação. O pix fica como chegou; a baixa
-- nas cobranças é derivada (da diária mais antiga para a frente) e marcada em
-- payments."settledByReceipt", para poder ser refeita a cada lançamento.
CREATE TABLE "rent_receipts" (
    "id" TEXT NOT NULL,
    "rentalId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rent_receipts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "rent_receipts_rentalId_idx" ON "rent_receipts"("rentalId");

ALTER TABLE "rent_receipts" ADD CONSTRAINT "rent_receipts_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "rentals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "payments" ADD COLUMN "settledByReceipt" BOOLEAN NOT NULL DEFAULT false;
