-- Lacunas resolvidas (o log de auditoria não muda).
CREATE TABLE "ai_gap_resolutions" (
    "auditLogId" TEXT NOT NULL,
    "resolvedByUserId" TEXT,
    "note" TEXT,
    "resolvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_gap_resolutions_pkey" PRIMARY KEY ("auditLogId")
);
