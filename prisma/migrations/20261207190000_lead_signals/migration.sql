-- CreateTable
CREATE TABLE "lead_signals" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "channel" TEXT,
    "ip" TEXT,
    "network" JSONB,
    "userAgent" TEXT,
    "acceptLanguage" TEXT,
    "client" JSONB,
    "visitorId" TEXT,
    "deviceHash" TEXT,
    "anonymizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_signals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lead_signals_leadId_idx" ON "lead_signals"("leadId");
CREATE INDEX "lead_signals_visitorId_idx" ON "lead_signals"("visitorId");
CREATE INDEX "lead_signals_deviceHash_idx" ON "lead_signals"("deviceHash");
CREATE INDEX "lead_signals_ip_idx" ON "lead_signals"("ip");

-- AddForeignKey
ALTER TABLE "lead_signals" ADD CONSTRAINT "lead_signals_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
