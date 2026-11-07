import { decode, encode } from "next-auth/jwt";
import { env } from "@/infra/config/env";

/**
 * Bearer token of the SPA (pistalivre-webapp). Same payload as the Auth.js
 * session (`id`/`role`/`kind`), signed with the same AUTH_SECRET, but under its
 * OWN salt: a Bearer token can't be replayed as the session cookie, nor the
 * cookie as a Bearer. Lives in its own module because the custom server
 * (Socket.io handshake) also reads it.
 */
const API_TOKEN_SALT = "pistalivre.api-token";

// Same lifetime Auth.js gives the cookie session (30 days).
export const API_TOKEN_MAX_AGE = 30 * 24 * 60 * 60;

export interface ApiTokenPayload {
  id: string;
  role: string;
  kind: string; // "user" (staff) | "customer"
}

export function signApiToken(payload: ApiTokenPayload): Promise<string> {
  return encode({
    token: { ...payload, sub: payload.id },
    secret: env.AUTH_SECRET,
    salt: API_TOKEN_SALT,
    maxAge: API_TOKEN_MAX_AGE,
  });
}

/** Payload of a valid, unexpired token — or null for anything else. */
export async function verifyApiToken(
  token: string,
): Promise<ApiTokenPayload | null> {
  try {
    const payload = await decode({
      token,
      secret: env.AUTH_SECRET,
      salt: API_TOKEN_SALT,
    });
    const id = payload?.id ?? payload?.sub;
    if (
      typeof id !== "string" ||
      typeof payload?.kind !== "string" ||
      typeof payload?.role !== "string"
    ) {
      return null;
    }
    return { id, role: payload.role, kind: payload.kind };
  } catch {
    return null; // wrong secret/salt, malformed or expired
  }
}

/** Token from an `Authorization: Bearer <token>` header, if any. */
export function bearerFrom(header: string | null | undefined): string | null {
  const match = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? "");
  return match ? match[1].trim() : null;
}
