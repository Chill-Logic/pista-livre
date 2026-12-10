import { prisma } from "@/infra/db/prisma";

/**
 * Request keys in Postgres (`request_keys`), shared by every instance and
 * surviving restarts: the `Idempotency-Key` of v1 writes and the replay guard
 * of signed service-app requests. Both claim a key with one atomic
 * `INSERT … ON CONFLICT`: an expired row is taken over, a live one is not.
 */

export interface StoredResponse {
  status: number;
  body: string;
  contentType: string | null;
}

/**
 * Claims `key` until `expiresAt`. True = this caller owns it now (new key, or
 * the previous claim had expired).
 */
export async function claimRequestKey(key: string, kind: string, expiresAt: Date): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    INSERT INTO "request_keys" ("key", "kind", "status", "body", "contentType", "expiresAt", "createdAt")
    VALUES (${key}, ${kind}, NULL, NULL, NULL, ${expiresAt}, now())
    ON CONFLICT ("key") DO UPDATE
      SET "kind" = EXCLUDED."kind", "status" = NULL, "body" = NULL, "contentType" = NULL,
          "expiresAt" = EXCLUDED."expiresAt", "createdAt" = now()
      WHERE "request_keys"."expiresAt" <= now()
    RETURNING "key"`;
  return rows.length === 1;
}

/** The stored response of a claimed key (null while the first request still runs, or gone). */
export async function readRequestKey(key: string): Promise<{ done: StoredResponse | null; live: boolean }> {
  const row = await prisma.requestKey.findUnique({ where: { key } });
  if (!row || row.expiresAt <= new Date()) return { done: null, live: false };
  if (row.status == null) return { done: null, live: true };
  return { done: { status: row.status, body: row.body ?? "", contentType: row.contentType }, live: true };
}

export async function storeRequestKeyResponse(key: string, response: StoredResponse, expiresAt: Date): Promise<void> {
  await prisma.requestKey.update({
    where: { key },
    data: { status: response.status, body: response.body, contentType: response.contentType, expiresAt },
  });
}

export async function releaseRequestKey(key: string): Promise<void> {
  await prisma.requestKey.deleteMany({ where: { key } });
}

/** Periodic cleanup (jobs): rows past their expiry. */
export async function sweepRequestKeys(now = new Date()): Promise<number> {
  const { count } = await prisma.requestKey.deleteMany({ where: { expiresAt: { lte: now } } });
  return count;
}
