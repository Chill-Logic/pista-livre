-- Colours of a catalogue item, each with its own picture. Additive.
CREATE TABLE "catalog_item_variants" (
    "id" TEXT NOT NULL,
    "catalogItemId" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "imageKey" TEXT,
    "imageContentType" TEXT,
    "imageUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "catalog_item_variants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "catalog_item_variants_catalogItemId_color_key" ON "catalog_item_variants"("catalogItemId", "color");

ALTER TABLE "catalog_item_variants" ADD CONSTRAINT "catalog_item_variants_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "catalog_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
