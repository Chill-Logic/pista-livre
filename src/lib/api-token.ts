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
  /** Row's `tokenVersion` at signing; a password change bumps it (revocation). */
  ver: number;
  /**
   * Partner token minted by an ADMIN to see the partner area as the partner
   * ("Ver como o parceiro"): the admin's user id. Read only, short-lived.
   */
  viewAs?: string;
}

/** Lifetime of a "Ver como o parceiro" token. */
export const VIEW_AS_MAX_AGE = 2 * 60 * 60;

export function signApiToken(payload: ApiTokenPayload, maxAge = API_TOKEN_MAX_AGE): Promise<string> {
  return encode({
    token: { ...payload, sub: payload.id },
    secret: env.AUTH_SECRET,
    salt: API_TOKEN_SALT,
    maxAge,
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
    // Tokens signed before versioning carry no `ver`: they were version 0.
    const ver = typeof payload.ver === "number" ? payload.ver : 0;
    const viewAs = typeof payload.viewAs === "string" ? payload.viewAs : undefined;
    return { id, role: payload.role, kind: payload.kind, ver, ...(viewAs ? { viewAs } : {}) };
  } catch {
    return null; // wrong secret/salt, malformed or expired
  }
}

/** Token from an `Authorization: Bearer <token>` header, if any. */
export function bearerFrom(header: string | null | undefined): string | null {
  const match = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? "");
  return match ? match[1].trim() : null;
}
