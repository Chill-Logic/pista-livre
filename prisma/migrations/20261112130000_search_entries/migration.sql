-- Smart search (Ctrl+K): one row per findable record, projected from the real
-- tables by SearchIndexService (diff by `hash`). Texts arrive already folded
-- (no accents, lower case) from the app, so the 'simple' config is enough and
-- no unaccent extension is needed. pg_trgm gives typo tolerance.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE "search_entries" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "body" TEXT,
    "keywords" TEXT,
    "searchText" TEXT NOT NULL,
    "tsv" tsvector,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "dates" DATE[] NOT NULL DEFAULT ARRAY[]::DATE[],
    "amounts" DECIMAL(12,2)[] NOT NULL DEFAULT ARRAY[]::DECIMAL(12,2)[],
    "boost" INTEGER NOT NULL DEFAULT 0,
    "occurredAt" TIMESTAMP(3),
    "details" JSONB NOT NULL DEFAULT '[]',
    "hash" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "search_entries_entityType_entityId_key" ON "search_entries"("entityType", "entityId");
CREATE INDEX "search_entries_companyId_idx" ON "search_entries"("companyId");
CREATE INDEX "search_entries_tsv_idx" ON "search_entries" USING GIN ("tsv");
CREATE INDEX "search_entries_searchText_trgm_idx" ON "search_entries" USING GIN ("searchText" gin_trgm_ops);
CREATE INDEX "search_entries_dates_idx" ON "search_entries" USING GIN ("dates");
CREATE INDEX "search_entries_amounts_idx" ON "search_entries" USING GIN ("amounts");

-- Text pulled from PDFs (receipts, invoices) for the search. Only document
-- kinds without customer PII are extracted (see DocumentTextExtractor).
CREATE TABLE "document_texts" (
    "documentId" TEXT NOT NULL,
    "text" TEXT,
    "status" TEXT NOT NULL,
    "extractedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_texts_pkey" PRIMARY KEY ("documentId"),
    CONSTRAINT "document_texts_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
