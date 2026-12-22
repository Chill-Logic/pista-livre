import { container } from "@/infra/container";
import { clientIp } from "@/lib/client-ip";
import { hitRateLimit } from "@/lib/rate-limit";
import { verifyTurnstile } from "@/lib/turnstile";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * How much one IP may SEND on the public forms. Opening a lead is the costly
 * one (it lands in the CRM): a person fills it once or twice; a family on the
 * same Wi-Fi a few times a day. 2026-12-22 a script sent ~20 in an hour.
 */
export const PUBLIC_SUBMIT_LIMITS = {
  /** Opening a lead (quero alugar / questionário / pré-cadastro). */
  start: { perWindow: 3, windowMs: 10 * MINUTE, perDay: 8 },
  /** Steps inside an open questionnaire (qualification, plan, registration). */
  step: { perWindow: 15, windowMs: 10 * MINUTE, perDay: 60 },
} as const;

export type PublicGuardResult =
  | { ok: true; ip: string | null }
  /** Blocked by the team: answer as if it worked and record nothing. */
  | { ok: false; silent: true }
  | { ok: false; silent: false; code: string; status: number; message: string };

/**
 * Networks that LOOK like servers but carry real people: iCloud Private
 * Relay (Safari on iPhones with iCloud+) leaves through Cloudflare (13335)
 * and Akamai's relay network (36183). They still count in the lead's score
 * and still face Turnstile — only the hard refusal skips them.
 */
const PRIVATE_RELAY_ASNS = new Set([13335, 36183]);

const TOO_MANY = "Muitas tentativas. Tente novamente mais tarde ou fale com a gente pelo WhatsApp.";

/**
 * Every protection of a public SUBMIT, in order:
 * 1. limit per IP (per window and per day);
 * 2. block list (IP or browser id marked by the team) → silent success;
 * 3. server/VPN networks (datacenter ASN) are refused — people send from home
 *    or 4G; the message says how to get through (turn the VPN off / WhatsApp);
 * 4. Cloudflare Turnstile, when `human` is asked and the keys are configured.
 */
export async function guardPublicSubmit(
  headers: Headers,
  opts: {
    bucket: string;
    kind: keyof typeof PUBLIC_SUBMIT_LIMITS;
    visitorId?: string | null;
    /** Turnstile token from the form; pass `human: true` to require it. */
    human?: boolean;
    turnstileToken?: string | null;
  },
): Promise<PublicGuardResult> {
  const ip = clientIp(headers);
  const key = ip ?? "unknown";
  const limits = PUBLIC_SUBMIT_LIMITS[opts.kind];
  const burst = hitRateLimit(`${opts.bucket}:${key}`, {
    limit: limits.perWindow,
    windowMs: limits.windowMs,
    blockMs: limits.windowMs,
  });
  const daily = burst.allowed
    ? hitRateLimit(`${opts.bucket}:day:${key}`, { limit: limits.perDay, windowMs: DAY })
    : burst;
  if (!burst.allowed || !daily.allowed) {
    return { ok: false, silent: false, code: "RATE_LIMITED", status: 429, message: TOO_MANY };
  }

  if (await container.publicBlocks.isBlocked({ ip, visitorId: opts.visitorId?.slice(0, 64) ?? null })) {
    console.warn(`[public-guard] bloqueado (${opts.bucket}) ip=${ip ?? "?"}`);
    return { ok: false, silent: true };
  }

  const network = ip ? container.leadSignals.lookupNetwork(ip) : null;
  if (network?.kind === "DATACENTER" && !PRIVATE_RELAY_ASNS.has(network.asn ?? -1)) {
    return {
      ok: false,
      silent: false,
      code: "NETWORK_NOT_ALLOWED",
      status: 403,
      message:
        "Não conseguimos receber pelo tipo de conexão que você está usando (VPN ou servidor). Desligue a VPN e tente de novo, ou fale com a gente pelo WhatsApp.",
    };
  }

  if (opts.human && (await verifyTurnstile(opts.turnstileToken, ip)) === "FAILED") {
    return {
      ok: false,
      silent: false,
      code: "HUMAN_CHECK_FAILED",
      status: 403,
      message: "Não conseguimos confirmar que você não é um robô. Recarregue a página e tente de novo.",
    };
  }

  return { ok: true, ip };
}
