-- The default colour of a catalogue item (its cover picture). Additive.
ALTER TABLE "catalog_item_variants" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;
