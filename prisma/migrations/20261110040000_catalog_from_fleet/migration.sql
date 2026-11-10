-- The catalogue became the source of a vehicle's model: every model + year
-- already in the fleet enters it (no picture), so no existing unit is locked.
-- Idempotent: an item already there stays as it is.
INSERT INTO "catalog_items" ("id", "companyId", "modelId", "year", "active", "sortOrder", "createdAt", "updatedAt")
SELECT
    'cat' || substr(md5(v."modelId" || ':' || v."year"::text), 1, 22),
    MAX(v."companyId"),
    v."modelId",
    v."year",
    true,
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "vehicles" v
GROUP BY v."modelId", v."year"
ON CONFLICT ("modelId", "year") DO NOTHING;
