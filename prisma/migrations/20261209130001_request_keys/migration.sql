-- CreateTable
CREATE TABLE "request_keys" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" INTEGER,
    "body" TEXT,
    "contentType" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_keys_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "request_keys_expiresAt_idx" ON "request_keys"("expiresAt");

