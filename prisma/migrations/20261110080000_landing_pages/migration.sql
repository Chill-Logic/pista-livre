-- Public landing built in the staff editor: draft + published copy + versions. Additive.
CREATE TABLE "landing_pages" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "slug" TEXT NOT NULL,
    "draftData" JSONB,
    "draftUpdatedAt" TIMESTAMP(3),
    "draftUpdatedByUserId" TEXT,
    "publishedData" JSONB,
    "publishedAt" TIMESTAMP(3),
    "publishedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "landing_pages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "landing_pages_slug_key" ON "landing_pages"("slug");
CREATE INDEX "landing_pages_companyId_idx" ON "landing_pages"("companyId");
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "landing_page_versions" (
    "id" TEXT NOT NULL,
    "landingPageId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedByUserId" TEXT,

    CONSTRAINT "landing_page_versions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "landing_page_versions_landingPageId_publishedAt_idx" ON "landing_page_versions"("landingPageId", "publishedAt" DESC);
ALTER TABLE "landing_page_versions" ADD CONSTRAINT "landing_page_versions_landingPageId_fkey" FOREIGN KEY ("landingPageId") REFERENCES "landing_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
