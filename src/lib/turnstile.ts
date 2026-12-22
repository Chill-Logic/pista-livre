import { env } from "@/infra/config/env";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Site key for the webapp's widget, or null when the challenge is off. */
export function turnstileSiteKey(): string | null {
  return env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY ? env.TURNSTILE_SITE_KEY : null;
}

export type TurnstileResult = "OK" | "OFF" | "FAILED";

/**
 * Checks the Cloudflare Turnstile token the public form sent ("not a robot").
 * OFF = keys not configured (the rest of the protection still applies).
 * Cloudflare down = OK with a warning: an outage there must not stop real
 * leads; the per-IP limits and blocks keep working meanwhile.
 */
export async function verifyTurnstile(token: string | null | undefined, ip: string | null): Promise<TurnstileResult> {
  if (!turnstileSiteKey()) return "OFF";
  if (!token || token.length > 2048) return "FAILED";
  try {
    const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY!, response: token });
    if (ip) body.set("remoteip", ip);
    const res = await fetch(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      console.warn(`[turnstile] verificação respondeu ${res.status}; deixando passar`);
      return "OK";
    }
    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    if (data.success) return "OK";
    const codes = data["error-codes"] ?? [];
    // Our own config error is not the visitor's fault.
    if (codes.some((c) => c.startsWith("invalid-input-secret") || c === "missing-input-secret")) {
      console.warn("[turnstile] chave secreta inválida — confira TURNSTILE_SECRET_KEY", codes);
      return "OK";
    }
    return "FAILED";
  } catch (error) {
    console.warn("[turnstile] sem resposta da Cloudflare; deixando passar", error);
    return "OK";
  }
}
