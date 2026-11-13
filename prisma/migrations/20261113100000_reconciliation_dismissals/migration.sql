-- Conciliação do pix como SUGESTÃO: o par (linha do extrato, alvo) que a
-- pessoa dispensou ("não é este") nunca volta; targetKey = 'line' ignora a
-- linha inteira ("ignorar este pix").
CREATE TABLE "reconciliation_dismissals" (
    "id" TEXT NOT NULL,
    "bankKey" TEXT NOT NULL,
    "targetKey" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_dismissals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reconciliation_dismissals_bankKey_targetKey_key" ON "reconciliation_dismissals"("bankKey", "targetKey");
