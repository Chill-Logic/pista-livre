-- Phones by a canonical key (digits, DDI 55, mobile 9th digit — the same rule
-- as `canonicalPhone` in core/shared/phone.ts), so searches and the WhatsApp
-- lookups go straight to the database. The typed/shown phone is untouched.

-- Same rule as canonicalPhone(): digits; drop a leading 55 when 12+ digits;
-- 10 digits whose number starts with 6–9 gets the 9; only 10/11 digits count.
CREATE OR REPLACE FUNCTION pg_temp.canonical_phone(value TEXT) RETURNS TEXT AS $$
DECLARE d TEXT;
BEGIN
  d := regexp_replace(coalesce(value, ''), '\D', '', 'g');
  IF length(d) >= 12 AND left(d, 2) = '55' THEN d := substr(d, 3); END IF;
  IF length(d) = 10 AND substr(d, 3, 1) ~ '[6-9]' THEN d := left(d, 2) || '9' || substr(d, 3); END IF;
  IF length(d) NOT IN (10, 11) THEN RETURN NULL; END IF;
  RETURN '55' || d;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "phoneKey" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "user_phones" (
    "phoneKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "isMain" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "user_phones_pkey" PRIMARY KEY ("phoneKey")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "user_phones_userId_idx" ON "user_phones"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "customers_phoneKey_idx" ON "customers"("phoneKey");

-- AddForeignKey
ALTER TABLE "user_phones" DROP CONSTRAINT IF EXISTS "user_phones_userId_fkey";
ALTER TABLE "user_phones" ADD CONSTRAINT "user_phones_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill (idempotent). Customers: every row with a full number.
UPDATE "customers" SET "phoneKey" = pg_temp.canonical_phone("phone")
WHERE "phoneKey" IS DISTINCT FROM pg_temp.canonical_phone("phone");

-- Users: the main phone first, then the extra ones. The app already refused a
-- number on two users; should two collide anyway, the first one keeps it (the
-- bot already answered neither), never a failed migration.
INSERT INTO "user_phones" ("phoneKey", "userId", "isMain")
SELECT k, "id", true FROM (
  SELECT "id", pg_temp.canonical_phone("phone") AS k FROM "users"
) u WHERE k IS NOT NULL
ON CONFLICT ("phoneKey") DO NOTHING;

INSERT INTO "user_phones" ("phoneKey", "userId", "isMain")
SELECT k, "id", false FROM (
  SELECT "id", pg_temp.canonical_phone(unnest("extraPhones")) AS k FROM "users"
) u WHERE k IS NOT NULL
ON CONFLICT ("phoneKey") DO NOTHING;
