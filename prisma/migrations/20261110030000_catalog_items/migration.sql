-- Vehicle catalogue (model + year as a product, with its picture). Additive.
CREATE TABLE "catalog_items" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "modelId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "description" TEXT,
    "imageKey" TEXT,
    "imageContentType" TEXT,
    "imageUrl" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "catalog_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "catalog_items_modelId_year_key" ON "catalog_items"("modelId", "year");
CREATE INDEX "catalog_items_companyId_idx" ON "catalog_items"("companyId");

ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
