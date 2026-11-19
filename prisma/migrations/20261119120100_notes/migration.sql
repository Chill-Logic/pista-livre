-- Notas internas polimórficas (começa pela locação).
CREATE TYPE "NoteOwnerType" AS ENUM ('RENTAL');

CREATE TABLE "notes" (
    "companyId" TEXT,
    "id" TEXT NOT NULL,
    "ownerType" "NoteOwnerType" NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" TEXT,
    "body" TEXT NOT NULL DEFAULT '',
    "authorUserId" TEXT,
    "authorName" TEXT NOT NULL,
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "notes_ownerType_ownerId_idx" ON "notes"("ownerType", "ownerId");
CREATE INDEX "notes_companyId_idx" ON "notes"("companyId");
