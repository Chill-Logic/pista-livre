-- Flag de cliente de teste (visibilidade na lista de clientes).
ALTER TABLE "customers" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;
