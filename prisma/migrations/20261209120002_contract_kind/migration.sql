-- The kind of a contract is stamped when it is generated (it used to be read
-- from the slug of the PDF's document type on every signature). Backfill with
-- the rule the code used (contractKind in prisma-contract.repository.ts): the
-- PDF without a type, or typed "contrato"/"contrato-de-locacao" (with or
-- without "-assinado"), is the RENTAL contract; any other type is OTHER.
-- Idempotent: only rows still at the default are touched.
-- Contract.provider/externalId/signUrl are now deprecated (nobody reads or
-- writes them); they stay for a later cleanup.

-- CreateEnum
CREATE TYPE "ContractKind" AS ENUM ('RENTAL', 'OTHER');

-- AlterTable
ALTER TABLE "contracts" ADD COLUMN "kind" "ContractKind" NOT NULL DEFAULT 'RENTAL';

-- Backfill
UPDATE "contracts" c
SET "kind" = 'OTHER'
FROM "documents" d
JOIN "document_categories" dc ON dc."id" = d."categoryId"
WHERE c."documentId" = d."id"
  AND c."kind" = 'RENTAL'
  AND regexp_replace(dc."slug", '-assinado$', '') NOT IN ('contrato', 'contrato-de-locacao');
