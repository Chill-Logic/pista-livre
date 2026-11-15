-- Telefone do usuário da gestão e anexos em usuários e parceiros.
ALTER TABLE "users" ADD COLUMN "phone" TEXT;
ALTER TYPE "DocumentOwnerType" ADD VALUE 'USER';
ALTER TYPE "DocumentOwnerType" ADD VALUE 'PARTNER';
