import { decode } from "next-auth/jwt";
import { env } from "@/infra/config/env";
import { verifyApiToken } from "@/lib/api-token";

export interface SocketIdentity {
  kind: string; // "user" (staff) | "customer"
  id: string;
}

// Auth.js v5 session-cookie names; the same string is the JWT `salt`. Try the
// secure (prod/https) name first, then the plain (dev/http) one.
const COOKIE_NAMES = [
  "__Secure-authjs.session-token",
  "authjs.session-token",
];

/** Minimal cookie-header parser (avoids pulling a dep into the custom server). */
function parseCookies(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) out[name] = decodeURIComponent(value);
  }
  return out;
}

/**
 * Identify a Socket.io connection: the SPA's Bearer (`auth.token` in the
 * handshake) first, then the Auth.js session cookie (the Next pages). Rooms are
 * the same either way — only how the identity arrives differs.
 */
export async function identifySocketHandshake(handshake: {
  auth?: Record<string, unknown>;
  headers: { cookie?: string };
}): Promise<SocketIdentity | null> {
  const token = handshake.auth?.token;
  if (typeof token === "string" && token) {
    const payload = await verifyApiToken(token.replace(/^Bearer\s+/i, ""));
    return payload ? { kind: payload.kind, id: payload.id } : null;
  }
  return identifySocket(handshake.headers.cookie);
}

/**
 * Identify a Socket.io connection from its handshake cookies by decoding the
 * Auth.js session JWT (same secret/salt the app signs with). Returns null when
 * there's no valid session — the caller rejects the connection. Best-effort:
 * any decode failure is treated as "not authenticated".
 */
export async function identifySocket(
  cookieHeader: string | undefined,
): Promise<SocketIdentity | null> {
  if (!cookieHeader) return null;
  const cookies = parseCookies(cookieHeader);

  for (const salt of COOKIE_NAMES) {
    const token = cookies[salt];
    if (!token) continue;
    try {
      const payload = await decode({
        token,
        secret: env.AUTH_SECRET,
        salt,
      });
      const kind = payload?.kind;
      const id = (payload?.id ?? payload?.sub) as string | undefined;
      if (typeof kind === "string" && typeof id === "string") {
        return { kind, id };
      }
    } catch {
      // Wrong salt/secret or malformed — try the next candidate name.
    }
  }
  return null;
}
