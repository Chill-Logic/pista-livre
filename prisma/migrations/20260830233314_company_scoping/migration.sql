-- Fatia 3 multi-tenant: companyId (nullable) nas tabelas de escopo de empresa.
-- Aditivo: sem NOT NULL e sem mudar uniques (isso é Fatia 4). Backfill à
-- empresa única roda no seed-config (após a company existir).

ALTER TABLE "users" ADD COLUMN "companyId" TEXT;
CREATE INDEX "users_companyId_idx" ON "users"("companyId");
ALTER TABLE "users" ADD CONSTRAINT "users_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customers" ADD COLUMN "companyId" TEXT;
CREATE INDEX "customers_companyId_idx" ON "customers"("companyId");
ALTER TABLE "customers" ADD CONSTRAINT "customers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vehicles" ADD COLUMN "companyId" TEXT;
CREATE INDEX "vehicles_companyId_idx" ON "vehicles"("companyId");
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "rentals" ADD COLUMN "companyId" TEXT;
CREATE INDEX "rentals_companyId_idx" ON "rentals"("companyId");
ALTER TABLE "rentals" ADD CONSTRAINT "rentals_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "contracts" ADD COLUMN "companyId" TEXT;
CREATE INDEX "contracts_companyId_idx" ON "contracts"("companyId");
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "contract_templates" ADD COLUMN "companyId" TEXT;
CREATE INDEX "contract_templates_companyId_idx" ON "contract_templates"("companyId");
ALTER TABLE "contract_templates" ADD CONSTRAINT "contract_templates_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payments" ADD COLUMN "companyId" TEXT;
CREATE INDEX "payments_companyId_idx" ON "payments"("companyId");
ALTER TABLE "payments" ADD CONSTRAINT "payments_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "reimbursement_requests" ADD COLUMN "companyId" TEXT;
CREATE INDEX "reimbursement_requests_companyId_idx" ON "reimbursement_requests"("companyId");
ALTER TABLE "reimbursement_requests" ADD CONSTRAINT "reimbursement_requests_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "documents" ADD COLUMN "companyId" TEXT;
CREATE INDEX "documents_companyId_idx" ON "documents"("companyId");
ALTER TABLE "documents" ADD CONSTRAINT "documents_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inspections" ADD COLUMN "companyId" TEXT;
CREATE INDEX "inspections_companyId_idx" ON "inspections"("companyId");
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "maintenances" ADD COLUMN "companyId" TEXT;
CREATE INDEX "maintenances_companyId_idx" ON "maintenances"("companyId");
ALTER TABLE "maintenances" ADD CONSTRAINT "maintenances_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "suppliers" ADD COLUMN "companyId" TEXT;
CREATE INDEX "suppliers_companyId_idx" ON "suppliers"("companyId");
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "financings" ADD COLUMN "companyId" TEXT;
CREATE INDEX "financings_companyId_idx" ON "financings"("companyId");
ALTER TABLE "financings" ADD CONSTRAINT "financings_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inspection_requirements" ADD COLUMN "companyId" TEXT;
CREATE INDEX "inspection_requirements_companyId_idx" ON "inspection_requirements"("companyId");
ALTER TABLE "inspection_requirements" ADD CONSTRAINT "inspection_requirements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inspection_policy" ADD COLUMN "companyId" TEXT;
CREATE INDEX "inspection_policy_companyId_idx" ON "inspection_policy"("companyId");
ALTER TABLE "inspection_policy" ADD CONSTRAINT "inspection_policy_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
