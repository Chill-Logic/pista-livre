-- CreateEnum
CREATE TYPE "DocumentOwnerType" AS ENUM ('VEHICLE', 'CUSTOMER', 'RENTAL');

-- DropForeignKey
ALTER TABLE "documents" DROP CONSTRAINT "documents_customerId_fkey";

-- DropForeignKey
ALTER TABLE "documents" DROP CONSTRAINT "documents_rentalId_fkey";

-- DropForeignKey
ALTER TABLE "documents" DROP CONSTRAINT "documents_vehicleId_fkey";

-- DropIndex
DROP INDEX "documents_rentalId_idx";

-- DropIndex
DROP INDEX "documents_vehicleId_idx";

-- AlterTable
ALTER TABLE "documents" DROP COLUMN "customerId",
DROP COLUMN "rentalId",
DROP COLUMN "type",
DROP COLUMN "vehicleId",
ADD COLUMN     "categoryId" TEXT,
ADD COLUMN     "ownerId" TEXT NOT NULL,
ADD COLUMN     "ownerType" "DocumentOwnerType" NOT NULL;

-- DropEnum
DROP TYPE "DocumentType";

-- CreateTable
CREATE TABLE "document_categories" (
    "id" TEXT NOT NULL,
    "ownerType" "DocumentOwnerType" NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_categories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "document_categories_ownerType_idx" ON "document_categories"("ownerType");

-- CreateIndex
CREATE UNIQUE INDEX "document_categories_ownerType_slug_key" ON "document_categories"("ownerType", "slug");

-- CreateIndex
CREATE INDEX "documents_ownerType_ownerId_idx" ON "documents"("ownerType", "ownerId");

-- CreateIndex
CREATE INDEX "documents_categoryId_idx" ON "documents"("categoryId");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "document_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

