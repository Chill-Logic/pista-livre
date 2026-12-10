-- Service app secret rotation: the previous secret stays valid until the app
-- signs with the new one (or it expires). Existing rows: no previous secret.
ALTER TABLE "oauth_clients" ADD COLUMN IF NOT EXISTS "previousSecretCipher" TEXT,
ADD COLUMN IF NOT EXISTS "previousSecretExpiresAt" TIMESTAMP(3);
