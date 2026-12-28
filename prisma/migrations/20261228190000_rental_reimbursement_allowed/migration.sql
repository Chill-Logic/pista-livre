-- "Pode pedir reembolso" (28/12/2026): só pesa na regra CUSTOMER_OIL, em que o
-- reembolso nasce desligado. Na COMPANY o cliente sempre pode pedir.
ALTER TABLE "rentals" ADD COLUMN "reimbursementAllowed" BOOLEAN NOT NULL DEFAULT false;
