ALTER TABLE "payments" ADD COLUMN "cardPassInstallmentFee" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "cardPassAnticipation" BOOLEAN NOT NULL DEFAULT true;
