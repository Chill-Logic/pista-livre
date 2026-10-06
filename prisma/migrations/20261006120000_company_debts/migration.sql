-- Débitos da empresa: empréstimos que a locadora TOMOU (o outro lado do
-- Payment). O credor pode ser cliente, fornecedor, alguém da equipe ou alguém
-- de fora (OTHER, só o nome). O saldo nunca é coluna — deriva do principal +
-- juros menos a soma dos pagamentos.
CREATE TYPE "DebtLenderType" AS ENUM ('CUSTOMER', 'SUPPLIER', 'USER', 'OTHER');

CREATE TABLE "debts" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "lenderType" "DebtLenderType" NOT NULL,
    "lenderCustomerId" TEXT,
    "lenderSupplierId" TEXT,
    "lenderUserId" TEXT,
    "lenderName" TEXT NOT NULL,
    "principal" DECIMAL(10,2) NOT NULL,
    "interestPercent" DECIMAL(5,2),
    "borrowedAt" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "debts_pkey" PRIMARY KEY ("id")
);

-- N pagamentos por dívida (um pouco hoje, um pouco amanhã).
CREATE TABLE "debt_payments" (
    "id" TEXT NOT NULL,
    "debtId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "debt_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "debts_lenderCustomerId_idx" ON "debts"("lenderCustomerId");
CREATE INDEX "debts_lenderSupplierId_idx" ON "debts"("lenderSupplierId");
CREATE INDEX "debts_lenderUserId_idx" ON "debts"("lenderUserId");
CREATE INDEX "debts_companyId_idx" ON "debts"("companyId");
CREATE INDEX "debt_payments_debtId_idx" ON "debt_payments"("debtId");

ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Escopo de empresa (Fatia 3): FK no SQL cru, como nas demais tabelas.
ALTER TABLE "debts" ADD CONSTRAINT "debts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Elos finos com o credor que já está na base. SET NULL: o nome em snapshot
-- continua contando a história se o cadastro sumir.
ALTER TABLE "debts" ADD CONSTRAINT "debts_lenderCustomerId_fkey" FOREIGN KEY ("lenderCustomerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "debts" ADD CONSTRAINT "debts_lenderSupplierId_fkey" FOREIGN KEY ("lenderSupplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "debts" ADD CONSTRAINT "debts_lenderUserId_fkey" FOREIGN KEY ("lenderUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
