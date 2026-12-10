-- One vehicle, one rental in progress — enforced by the database too (the
-- service already checks, with a friendly message, but two requests at the
-- same time could both pass the check). Only SYSTEM rentals (MANUAL =
-- retroactive history may overlap) and only the open statuses of
-- OPEN_RENTAL_STATUSES (core/rentals/rental-vehicle-status.ts).
--
-- Safe on existing data: if production already has a vehicle in two open
-- rentals, the index is NOT created (a WARNING goes to the deploy log) instead
-- of failing the migration and locking every later deploy (P3018). Check
-- before / after deploying:
--
--   SELECT "vehicleId", array_agg("code" ORDER BY "createdAt") AS rentals
--   FROM "rentals"
--   WHERE "source" = 'SYSTEM'
--     AND "status" IN ('RESERVED','CONTRACT_PENDING','SIGNED','AWAITING_CAUTION','AWAITING_DELIVERY','ACTIVE')
--   GROUP BY "vehicleId" HAVING count(*) > 1;
--
-- If it returns rows: fix them in the app (end/cancel the stale one) and run
-- the CREATE UNIQUE INDEX below by hand (it is idempotent).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "rentals"
    WHERE "source" = 'SYSTEM'
      AND "status" IN ('RESERVED','CONTRACT_PENDING','SIGNED','AWAITING_CAUTION','AWAITING_DELIVERY','ACTIVE')
    GROUP BY "vehicleId" HAVING count(*) > 1
  ) THEN
    RAISE WARNING 'rentals_one_open_per_vehicle NOT created: a vehicle is in two open rentals (see the check query in this migration)';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS "rentals_one_open_per_vehicle" ON "rentals" ("vehicleId")
    WHERE "source" = 'SYSTEM'
      AND "status" IN ('RESERVED','CONTRACT_PENDING','SIGNED','AWAITING_CAUTION','AWAITING_DELIVERY','ACTIVE');
  END IF;
END $$;
