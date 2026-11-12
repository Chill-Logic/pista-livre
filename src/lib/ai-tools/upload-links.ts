import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Long enough to send a handful of receipts; short enough not to linger. */
export const UPLOAD_LINK_TTL_MS = 10 * 60 * 1000;

const sign = (secret: string, body: string) =>
  createHmac("sha256", `ai-upload:${secret}`).update(body).digest("base64url");

/**
 * A link an MCP client (one that can run `curl`) uses to send files to the
 * AI, as the person who asked — the MCP protocol itself carries no bytes.
 * Stateless: `<payload>.<hmac>`, payload = who + until when + a nonce. Bound
 * to the person; anyone holding it can upload for 10 minutes, nothing else
 * (the files land unfiled, in that person's "documentos enviados").
 */
export function createUploadToken(secret: string, userId: string, now = Date.now()): { token: string; expiresAt: Date } {
  const expiresAt = new Date(now + UPLOAD_LINK_TTL_MS);
  const body = Buffer.from(
    JSON.stringify({ u: userId, e: expiresAt.getTime(), n: randomBytes(9).toString("base64url") }),
  ).toString("base64url");
  return { token: `${body}.${sign(secret, body)}`, expiresAt };
}

/** The person behind a valid, unexpired token; null otherwise (never throws). */
export function readUploadToken(secret: string, token: string, now = Date.now()): { userId: string } | null {
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) return null;
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { u?: unknown; e?: unknown };
    if (typeof data.u !== "string" || !data.u || typeof data.e !== "number" || data.e <= now) return null;
    return { userId: data.u };
  } catch {
    return null;
  }
}
