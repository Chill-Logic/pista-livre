import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed requests of a SERVICE APP (the WhatsApp bridge). The secret never
 * travels: each request carries the app id, a timestamp and an HMAC-SHA256 of
 * what matters (method, path, acting phone and the body). A captured request
 * can't be altered (the signature breaks) nor reused after 5 minutes — and the
 * route refuses the same signature twice inside that window.
 *
 * The bridge holds ONE string, the token `pls_<clientId>.<secret>`; the other
 * side of the same contract lives in `whatsapp-bridge` (locari-chat connector).
 */

export const SERVICE_TOKEN_PREFIX = "pls_";
export const SIGNATURE_MAX_AGE_MS = 5 * 60 * 1000;

export interface SignedParts {
  /** Unix epoch in milliseconds, as sent in `X-Locari-Timestamp`. */
  timestamp: string;
  method: string;
  /** URL pathname, e.g. `/api/v1/ai/chat`. */
  path: string;
  phone: string;
  body: string;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** `pls_<clientId>.<secret>` → its parts (null = not a service token). */
export function parseServiceToken(token: string): { clientId: string; secret: string } | null {
  if (!token.startsWith(SERVICE_TOKEN_PREFIX)) return null;
  const rest = token.slice(SERVICE_TOKEN_PREFIX.length);
  const dot = rest.indexOf(".");
  if (dot <= 0 || dot === rest.length - 1) return null;
  return { clientId: rest.slice(0, dot), secret: rest.slice(dot + 1) };
}

export function formatServiceToken(clientId: string, secret: string): string {
  return `${SERVICE_TOKEN_PREFIX}${clientId}.${secret}`;
}

/** What is signed: every part the request depends on, the body as its sha256. */
export function signingPayload(parts: SignedParts): string {
  return [parts.timestamp, parts.method.toUpperCase(), parts.path, parts.phone, sha256(parts.body)].join("\n");
}

/** `v1=<hex>` — the `X-Locari-Signature` header. */
export function signServiceRequest(secret: string, parts: SignedParts): string {
  return `v1=${createHmac("sha256", secret).update(signingPayload(parts)).digest("hex")}`;
}

export type SignatureCheck = "ok" | "bad" | "expired";

export function verifyServiceSignature(
  secret: string,
  parts: SignedParts,
  signature: string,
  now: number = Date.now(),
): SignatureCheck {
  const ts = Number(parts.timestamp);
  if (!Number.isFinite(ts)) return "bad";
  const expected = Buffer.from(signServiceRequest(secret, parts));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "bad";
  return Math.abs(now - ts) > SIGNATURE_MAX_AGE_MS ? "expired" : "ok";
}
